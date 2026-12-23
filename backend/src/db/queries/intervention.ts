import {
    and,
    asc,
    desc,
    eq,
    getTableColumns,
    gte,
    isNotNull,
    isNull,
    or,
    sql,
    type SQL,
    type SQLWrapper,
} from "drizzle-orm";
import { db } from "../index";
import {
    collaboratorTable,
    customerDeviceTable,
    customerTable,
    deviceTable,
    interventionTable,
    IssueTable,
    technicianTable,
    type InterventionSettlement,
    type InterventionStatus,
    type InterventionType,
} from "../schema";
import type { NewIntervention, UpdateIntervention } from "../types";
import { takeUnpaginated, type UnpaginatedLimit } from "./pagination";
import { syncInterventionCash } from "./cashMovement";
import { customerName, customerNameOrDash, personName } from "./personName";
import { containsText, containsTextAccentInsensitive, matchesAllWords, parseIdSearch } from "./search";
import { currentLocalDay, currentMonthKey, onLocalDays } from "./timeZone";

type InterventionSortBy = "createdAt" | "interventionDate" | "customer" | "status";

type ListInterventionsParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    /**
     * Il filtro "Stato" della tabella: `open` sono gli aperti (senza chiusura), una chiusura sono
     * gli interventi chiusi così (0054). `scheduled` e `completed` restano per i link salvati prima.
     */
    status?: InterventionStatusFilter;
    type?: "all" | InterventionType;
    dateFrom?: string;
    dateTo?: string;
    scheduledDate?: string;
    /** Intervallo sulla data dell'intervento, non su quella di creazione: lo usa il calendario. */
    scheduledFrom?: string;
    scheduledTo?: string;
    customerId?: number;
    collaboratorId?: number;
    /** I laboratori affidati a un tecnico esterno: li elenca la sua scheda. */
    technicianId?: number;
    contractId?: number;
    /** Solo i pagati, da fatturare e non ancora fatturati: la card "Da fatturare" della dashboard. */
    billing?: "to_invoice";
    sortBy?: InterventionSortBy;
    sortOrder?: "asc" | "desc";
    /** Il fuso in cui leggere i giorni delle date di creazione: vedi `timeZone.ts`. */
    timeZone: string;
    /** Tetto e comportamento senza paginazione: gli export passano `exportRowLimit`. */
    unpaginatedLimit?: UnpaginatedLimit;
};

/**
 * Un elenco di id come un solo parametro (`= ANY($1)`), non uno per valore come `inArray`: una
 * ricerca larga ("a") trova migliaia di clienti, e node-postgres accetta al massimo 65.535
 * parametri per query. Senza id la condizione non c'è.
 */
const isAnyOf = (column: SQLWrapper, ids: number[]) =>
    ids.length > 0 ? sql`${column} = ANY(${sql.param(ids)}::int[])` : undefined;

const idsOf = (rows: { id: number }[]) => rows.map((row) => row.id);

/**
 * La ricerca libera degli interventi, in due passi.
 *
 * 1. Clienti, collaboratori, dispositivi e difetti che corrispondono, ognuno sui suoi indici: sono
 *    tabelle piccole rispetto agli interventi, e le quattro letture vanno in parallelo.
 * 2. Una condizione sulla sola tabella `intervention`: testo (descrizione, problema, note,
 *    password) oppure `customer_id = ANY(...)` e simili sugli id trovati.
 *
 * Fino al 2026-12-16 era una UNION di cinque query con i join, dentro `id IN (...)`. Due difetti,
 * misurati con `EXPLAIN ANALYZE` su 140.000 interventi e 20.000 clienti: con un cognome comune
 * ("rossi", 500 clienti) Postgres non sapeva quanti clienti sarebbero usciti, e invece di usare
 * l'indice su `customer_id` scorreva tutti gli interventi (seq scan + hash join); e la UNION girava
 * due volte, per la pagina e per il totale. Con gli id già in mano il pianificatore vede quanti
 * sono, combina gli indici trigram e quelli sulle chiavi esterne (BitmapOr), e il totale conta una
 * tabella sola. Pagina + totale: "rossi" 1.120 → circa 50 ms, "ma" 2.800 → 360 ms, "a" 4.000 →
 * 190 ms; una parola rara resta sotto i 5 ms. Le corrispondenze sono le stesse di prima: ogni ramo
 * della UNION era un join su una chiave esterna, cioè proprio "l'id sta fra quelli trovati".
 *
 * Dalla 0066 (laboratorio) la ricerca trova anche problema, note, password, dispositivo e difetto,
 * quelli che prima cercava la lista dei report. Tipo e stato non ci sono: nessuno dei due ha un
 * indice che regga un `ILIKE '%…%'`, e la pagina ha i due menù dedicati.
 *
 * Dal 2026-12-14 cliente e collaboratore si trovano come nella lista Clienti: "Anna Romano" (nome e
 * cognome in colonne diverse, in qualsiasi ordine) con `matchesAllWords`, e i nomi senza accenti
 * ("Nicolo" trova "Nicolò"): per il cliente sugli indici `immutable_unaccent` delle migration 0034
 * e 0056; i collaboratori non hanno quegli indici, ma sono poche righe.
 */
const interventionSearchCondition = async (search: string) => {
    const pattern = `%${search}%`;
    const idSearch = parseIdSearch(search);

    const [customerIds, collaboratorIds, deviceIds, issueIds] = await Promise.all([
        db
            .select({ id: customerTable.id })
            .from(customerTable)
            .where(
                or(
                    containsTextAccentInsensitive(customerTable.firstName, pattern),
                    containsTextAccentInsensitive(customerTable.lastName, pattern),
                    containsTextAccentInsensitive(customerTable.companyName, pattern),
                    containsText(customerTable.phoneNumber, pattern),
                    containsText(customerTable.phoneNumberSecondary, pattern),
                    matchesAllWords(
                        [customerTable.companyName, customerTable.firstName, customerTable.lastName],
                        search
                    )
                )
            )
            .then(idsOf),
        db
            .select({ id: collaboratorTable.id })
            .from(collaboratorTable)
            .where(
                or(
                    containsTextAccentInsensitive(collaboratorTable.firstName, pattern),
                    containsTextAccentInsensitive(collaboratorTable.lastName, pattern),
                    matchesAllWords([collaboratorTable.firstName, collaboratorTable.lastName], search)
                )
            )
            .then(idsOf),
        db.select({ id: deviceTable.id }).from(deviceTable).where(containsText(deviceTable.name, pattern)).then(idsOf),
        db
            .select({ id: IssueTable.id })
            .from(IssueTable)
            .where(containsText(IssueTable.description, pattern))
            .then(idsOf),
    ]);

    return or(
        idSearch != null ? eq(interventionTable.id, idSearch) : undefined,
        containsText(interventionTable.description, pattern),
        containsText(interventionTable.problem, pattern),
        containsText(interventionTable.note, pattern),
        containsText(interventionTable.password, pattern),
        isAnyOf(interventionTable.customerId, customerIds),
        isAnyOf(interventionTable.collaboratorId, collaboratorIds),
        isAnyOf(interventionTable.deviceId, deviceIds),
        isAnyOf(interventionTable.issueId, issueIds)
    );
};

/**
 * Prezzo più compenso del tecnico esterno; NULL se non c'è né l'uno né l'altro. A livello di modulo:
 * lista e dettaglio la espongono come `totalPrice`, senza che il client la ricalcoli.
 */
const totalPriceExpr = sql<
    number | null
>`CASE WHEN ${interventionTable.price} IS NULL AND ${interventionTable.technicianPrice} IS NULL THEN NULL ELSE coalesce(${interventionTable.price}, 0) + coalesce(${interventionTable.technicianPrice}, 0) END`;

/**
 * Da emettere fattura: chiuso come "da fatturare". È la riga gialla della tabella
 * (`getInterventionRowColor`); la usano sia il filtro `billing=to_invoice` della lista sia il
 * conteggio della dashboard, così la card e l'elenco su cui porta non possono dire due numeri
 * diversi. Dalla 0054 è un solo valore di `settlement`, che c'è solo sugli interventi chiusi.
 */
const toInvoiceCondition = eq(interventionTable.settlement, "to_invoice");

export type InterventionStatusFilter = "all" | "open" | InterventionStatus | InterventionSettlement;

const statusFilterCondition = (status: InterventionStatusFilter) => {
    if (status === "all") {
        return undefined;
    }

    if (status === "open" || status === "scheduled") {
        return isNull(interventionTable.settlement);
    }

    if (status === "completed") {
        return isNotNull(interventionTable.settlement);
    }

    return eq(interventionTable.settlement, status);
};

export const listInterventions = async ({
    page,
    pageSize,
    search,
    status = "all",
    type = "all",
    dateFrom,
    dateTo,
    scheduledDate,
    scheduledFrom,
    scheduledTo,
    customerId,
    collaboratorId,
    technicianId,
    contractId,
    billing,
    sortBy = "createdAt",
    sortOrder = "desc",
    unpaginatedLimit,
    timeZone,
}: ListInterventionsParams) => {
    const trimmedSearch = search?.trim();
    const searchCondition = trimmedSearch ? await interventionSearchCondition(trimmedSearch) : undefined;
    const statusCondition = statusFilterCondition(status);
    const typeCondition = type !== "all" ? eq(interventionTable.type, type) : undefined;
    const dateCondition = onLocalDays(interventionTable.created_at, { from: dateFrom, to: dateTo }, timeZone);
    const scheduledDateCondition = scheduledDate ? eq(interventionTable.interventionDate, scheduledDate) : undefined;

    /**
     * Intervallo sulla data dell'intervento, per il calendario.
     *
     * Prima c'era anche un ramo per i record senza data (collocati sulla data di creazione, come
     * fa ancora `useCalendarInterventions.toCalendarEvent` per gli eventuali dati vecchi già in
     * pagina), scritto come OR di due condizioni invece che come `coalesce(...)` perché un'
     * espressione calcolata non sarebbe stata coperta dagli indici. Dalla migration
     * 0037_intervention_date_not_null la colonna non può più essere NULL, quindi qui basta un
     * confronto diretto: il pianificatore usa l'indice su `intervention_date` senza altro.
     */
    const scheduledRangeBounds =
        scheduledFrom && scheduledTo
            ? { from: scheduledFrom, to: scheduledTo }
            : scheduledFrom
              ? { from: scheduledFrom, to: null }
              : scheduledTo
                ? { from: null, to: scheduledTo }
                : null;
    const inScheduledRange = (column: SQL | typeof interventionTable.interventionDate) =>
        scheduledRangeBounds?.from && scheduledRangeBounds.to
            ? sql`${column} BETWEEN ${scheduledRangeBounds.from} AND ${scheduledRangeBounds.to}`
            : scheduledRangeBounds?.from
              ? sql`${column} >= ${scheduledRangeBounds.from}`
              : sql`${column} <= ${scheduledRangeBounds?.to}`;
    const scheduledRangeCondition = scheduledRangeBounds
        ? inScheduledRange(interventionTable.interventionDate)
        : undefined;
    const customerCondition = customerId ? eq(interventionTable.customerId, customerId) : undefined;
    const collaboratorCondition = collaboratorId ? eq(interventionTable.collaboratorId, collaboratorId) : undefined;
    const technicianCondition = technicianId ? eq(interventionTable.technicianId, technicianId) : undefined;
    const contractCondition = contractId ? eq(interventionTable.contractId, contractId) : undefined;
    const billingCondition = billing === "to_invoice" ? toInvoiceCondition : undefined;
    const whereConditions = [
        statusCondition,
        typeCondition,
        dateCondition,
        scheduledDateCondition,
        scheduledRangeCondition,
        customerCondition,
        collaboratorCondition,
        technicianCondition,
        contractCondition,
        billingCondition,
        searchCondition,
    ].filter((condition): condition is NonNullable<typeof condition> => condition != null);
    const whereClause = whereConditions.length > 0 ? and(...whereConditions) : undefined;

    const customerSortExpr = customerNameOrDash();
    const sortColumn =
        sortBy === "customer"
            ? customerSortExpr
            : sortBy === "interventionDate"
              ? interventionTable.interventionDate
              : sortBy === "status"
                ? interventionTable.status
                : interventionTable.created_at;
    // L'id come spareggio: a parità di stato, data o cliente Postgres può cambiare ordine da una pagina
    // all'altra, e una riga esce due volte mentre un'altra non esce mai.
    const orderByClause =
        sortOrder === "asc"
            ? [asc(sortColumn), asc(interventionTable.id)]
            : [desc(sortColumn), desc(interventionTable.id)];

    // Vale sia per l'esportazione CSV che per la stampa riassuntiva (`summaryPrint.ts`): nessuna
    // delle due pagina, quindi entrambe finiscono nel ramo `takeUnpaginated` qui sotto. `problem`
    // e `note` arrivano a 4000 caratteri: leggerli per davvero solo qui, e non nell'elenco a
    // schermo, evita di gonfiare ogni pagina della tabella con testo che lì nessuno legge.
    const includeFullText = page == null || pageSize == null;

    const baseQuery = db
        .select({
            id: interventionTable.id,
            type: interventionTable.type,
            description: interventionTable.description,
            // Il problema del laboratorio sta sempre in lista (è la colonna «Difetto» insieme al catalogo).
            problem: includeFullText
                ? interventionTable.problem
                : sql<string | null>`CASE WHEN ${interventionTable.type} = 'lab' THEN ${interventionTable.problem} END`,
            note: includeFullText ? interventionTable.note : sql<string | null>`null`,
            price: interventionTable.price,
            paymentMethod: interventionTable.paymentMethod,
            settlement: interventionTable.settlement,
            invoiceNumber: interventionTable.invoiceNumber,
            invoiceDate: interventionTable.invoiceDate,
            status: interventionTable.status,
            interventionDate: interventionTable.interventionDate,
            startTime: interventionTable.startTime,
            endTime: interventionTable.endTime,
            customerId: interventionTable.customerId,
            collaboratorId: interventionTable.collaboratorId,
            contractId: interventionTable.contractId,
            // Solo laboratorio (null / false sugli altri tipi).
            deviceId: interventionTable.deviceId,
            device: deviceTable.name,
            issueId: interventionTable.issueId,
            issue: IssueTable.description,
            password: interventionTable.password,
            dataBackup: interventionTable.dataBackup,
            charger: interventionTable.charger,
            alerted: interventionTable.alerted,
            pickedUp: interventionTable.pickedUp,
            technicianId: interventionTable.technicianId,
            technicianName: personName(technicianTable.firstName, technicianTable.lastName),
            technicianPrice: interventionTable.technicianPrice,
            totalPrice: totalPriceExpr,
            customer: customerSortExpr,
            customerPhone: sql<
                string | null
            >`coalesce(${customerTable.phoneNumber}, ${customerTable.phoneNumberSecondary})`,
            collaborator: personName(collaboratorTable.firstName, collaboratorTable.lastName),
            createdAt: interventionTable.created_at,
            updatedAt: interventionTable.updated_at,
        })
        .from(interventionTable)
        .innerJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
        // Left join: sul laboratorio aperto il collaboratore può mancare, e solo il laboratorio ha le altre tre.
        .leftJoin(collaboratorTable, eq(collaboratorTable.id, interventionTable.collaboratorId))
        .leftJoin(deviceTable, eq(deviceTable.id, interventionTable.deviceId))
        .leftJoin(IssueTable, eq(IssueTable.id, interventionTable.issueId))
        .leftJoin(technicianTable, eq(technicianTable.id, interventionTable.technicianId));

    if (page == null || pageSize == null) {
        return takeUnpaginated(
            baseQuery.where(whereClause).orderBy(...orderByClause),
            "interventions",
            unpaginatedLimit
        );
    }

    /**
     * Il totale senza i join: `customer_id` è NOT NULL con chiave esterna e gli altri join sono
     * left join su chiavi primarie, quindi nessuno può né scartare né duplicare righe, e contare
     * `intervention` da sola dà lo stesso numero. Anche la ricerca guarda solo colonne di
     * `intervention` (vedi `interventionSearchCondition`).
     */
    const countQuery = db
        .select({ total: sql<number>`count(*)` })
        .from(interventionTable)
        .where(whereClause);

    const [items, totalCountRows] = await Promise.all([
        baseQuery
            .where(whereClause)
            .orderBy(...orderByClause)
            .limit(pageSize)
            .offset((page - 1) * pageSize),
        countQuery,
    ]);

    return {
        items,
        totalItems: Number(totalCountRows[0]?.total ?? 0),
    };
};

/** Gli ultimi `monthsCount` mesi fino a quello corrente del laboratorio, dal più vecchio. */
const getTrailingMonthKeys = (monthsCount: number, timeZone: string, now = new Date()) => {
    const [currentYear, currentMonth] = currentMonthKey(timeZone, now).split("-").map(Number);

    return Array.from({ length: monthsCount }, (_, index) => {
        // Date.UTC solo per l'aritmetica dei mesi (gennaio meno uno è dicembre dell'anno prima).
        const date = new Date(Date.UTC(currentYear, currentMonth - 1 - (monthsCount - 1 - index), 1));
        return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
    });
};

/** Gli interventi che hanno incassato: pagati, da fatturare, fatturati (non «non dovuto», non contratto). */
const revenueCondition = sql`${interventionTable.settlement} IN ('paid', 'to_invoice', 'invoiced')`;

/** L'incasso: prezzo più il compenso dell'eventuale tecnico esterno. */
const revenueSum = sql<number>`coalesce(sum(coalesce(${interventionTable.price}, 0) + coalesce(${interventionTable.technicianPrice}, 0)), 0)::int`;

/**
 * L'incasso del mese prima di quello in corso, ma solo fino allo stesso giorno: il confronto della
 * dashboard metteva il mese in corso (il 25 settembre: 25 giorni) contro l'intero mese precedente
 * (31), e a metà mese il calo era sempre "rosso" per niente. Se il mese prima è più corto (il 31
 * marzo contro febbraio) si ferma al suo ultimo giorno. `null` quando il mese richiesto non è quello
 * in corso: un mese chiuso si confronta con il mese intero prima.
 */
const getPreviousMonthToDateRevenue = async (targetMonthKey: string, timeZone: string, now: Date) => {
    const today = currentLocalDay(timeZone, now);

    if (targetMonthKey !== today.slice(0, 7)) {
        return null;
    }

    const [year, month] = targetMonthKey.split("-").map(Number);
    // Date.UTC solo per l'aritmetica: il giorno 0 del mese corrente è l'ultimo del precedente.
    const lastDayOfPrevious = new Date(Date.UTC(year, month - 1, 0));
    const previousMonthKey = `${lastDayOfPrevious.getUTCFullYear()}-${String(lastDayOfPrevious.getUTCMonth() + 1).padStart(2, "0")}`;
    const days = Math.min(Number(today.slice(8, 10)), lastDayOfPrevious.getUTCDate());

    const [row] = await db
        .select({ revenue: revenueSum })
        .from(interventionTable)
        .where(
            and(
                revenueCondition,
                sql`${interventionTable.interventionDate} BETWEEN ${`${previousMonthKey}-01`} AND ${`${previousMonthKey}-${String(days).padStart(2, "0")}`}`
            )
        );

    return { revenue: Number(row?.revenue ?? 0), days };
};

/**
 * I numeri della dashboard: conteggi per stato (tutti i tipi), quelli del solo laboratorio, e
 * l'incasso del mese su TUTTI gli interventi (il mese è quello della data dell'intervento).
 * L'incasso netto toglie il compenso dei tecnici esterni. La logica dell'incasso era di
 * `getReportStats`, ora su tutti gli interventi.
 */
export const getInterventionStats = async (month: string | undefined, timeZone: string, now = new Date()) => {
    const seriesMonthKeys = getTrailingMonthKeys(6, timeZone, now);
    const targetMonthKey = month ?? seriesMonthKeys[seriesMonthKeys.length - 1];
    const earliestMonthKey = [...seriesMonthKeys, targetMonthKey].sort()[0];
    const monthExpr = sql<string>`to_char(${interventionTable.interventionDate}, 'YYYY-MM')`;

    const [statusCountRows, toInvoiceRows, labRows, revenueRows, previousMonthToDate] = await Promise.all([
        db
            .select({ status: interventionTable.status, count: sql<number>`count(*)::int` })
            .from(interventionTable)
            .groupBy(interventionTable.status),
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(interventionTable)
            .where(toInvoiceCondition),
        db
            .select({
                open: sql<number>`count(*) FILTER (WHERE ${interventionTable.settlement} IS NULL)::int`,
                toInvoice: sql<number>`count(*) FILTER (WHERE ${toInvoiceCondition})::int`,
                closed: sql<number>`count(*) FILTER (WHERE ${interventionTable.settlement} IS NOT NULL)::int`,
            })
            .from(interventionTable)
            .where(eq(interventionTable.type, "lab")),
        db
            .select({
                month: monthExpr,
                revenue: revenueSum,
                // Compenso pagato ai tecnici esterni: l'incasso netto è il totale meno questa spesa.
                technicianCost: sql<number>`coalesce(sum(coalesce(${interventionTable.technicianPrice}, 0)), 0)::int`,
            })
            .from(interventionTable)
            .where(and(revenueCondition, gte(interventionTable.interventionDate, `${earliestMonthKey}-01`)))
            // Per posizione (la prima colonna, `month`), non ripetendo l'espressione.
            .groupBy(sql`1`),
        getPreviousMonthToDateRevenue(targetMonthKey, timeZone, now),
    ]);

    const countByStatus = new Map(statusCountRows.map((row) => [row.status, Number(row.count)]));
    const revenueByMonth = new Map(revenueRows.map((row) => [row.month, Number(row.revenue)]));
    const technicianCostByMonth = new Map(revenueRows.map((row) => [row.month, Number(row.technicianCost)]));
    const netRevenueOf = (monthKey: string) =>
        (revenueByMonth.get(monthKey) ?? 0) - (technicianCostByMonth.get(monthKey) ?? 0);

    return {
        scheduledCount: countByStatus.get("scheduled") ?? 0,
        completedCount: countByStatus.get("completed") ?? 0,
        toInvoiceCount: Number(toInvoiceRows[0]?.count ?? 0),
        lab: {
            openCount: Number(labRows[0]?.open ?? 0),
            toInvoiceCount: Number(labRows[0]?.toInvoice ?? 0),
            closedCount: Number(labRows[0]?.closed ?? 0),
        },
        monthlyRevenue: revenueByMonth.get(targetMonthKey) ?? 0,
        monthlyNetRevenue: netRevenueOf(targetMonthKey),
        previousMonthToDate,
        series: seriesMonthKeys.map((monthKey) => ({
            monthKey,
            value: revenueByMonth.get(monthKey) ?? 0,
            netValue: netRevenueOf(monthKey),
        })),
    };
};

export const getInterventionById = (id: number) =>
    db.select().from(interventionTable).where(eq(interventionTable.id, id));

/**
 * L'intervento con il nome e il telefono del cliente e il nome del collaboratore: la pagina di
 * dettaglio li mostra, e prima per trovarli scaricava l'intero elenco dei collaboratori più il
 * cliente con una richiesta a parte.
 *
 * La usano anche la stampa e l'email della ricevuta (`loadInterventionPrintContext`), che prima
 * riscrivevano gli stessi join per conto loro: da lì i due telefoni separati e l'email.
 */
export const getInterventionDetailById = (id: number) =>
    db
        .select({
            ...getTableColumns(interventionTable),
            customerName: customerName(),
            customerPhone: sql<
                string | null
            >`coalesce(${customerTable.phoneNumber}, ${customerTable.phoneNumberSecondary})`,
            customerPhoneNumber: customerTable.phoneNumber,
            customerPhoneSecondary: customerTable.phoneNumberSecondary,
            customerEmail: customerTable.email,
            collaboratorName: personName(collaboratorTable.firstName, collaboratorTable.lastName),
            // Solo laboratorio: nomi di dispositivo, difetto e tecnico dai cataloghi.
            device: deviceTable.name,
            issue: IssueTable.description,
            technicianName: personName(technicianTable.firstName, technicianTable.lastName),
            totalPrice: totalPriceExpr,
            deviceType: customerDeviceTable.type,
            deviceName: customerDeviceTable.name,
            deviceSerialNumber: customerDeviceTable.serialNumber,
            deviceModel: customerDeviceTable.model,
        })
        .from(interventionTable)
        .innerJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
        .leftJoin(collaboratorTable, eq(collaboratorTable.id, interventionTable.collaboratorId))
        .leftJoin(deviceTable, eq(deviceTable.id, interventionTable.deviceId))
        .leftJoin(IssueTable, eq(IssueTable.id, interventionTable.issueId))
        .leftJoin(technicianTable, eq(technicianTable.id, interventionTable.technicianId))
        .leftJoin(customerDeviceTable, eq(customerDeviceTable.id, interventionTable.customerDeviceId))
        .where(eq(interventionTable.id, id));

/**
 * `userId` è chi sta scrivendo: se l'intervento nasce già pagato in contanti entra in cassa a suo
 * nome (vedi `syncInterventionCash`). Create e modifica sono in una transazione perché la riga di
 * cassa si scrive insieme all'intervento.
 */
export const createIntervention = (data: NewIntervention, userId: number | null = null) =>
    db.transaction(async (tx) => {
        const created = await tx.insert(interventionTable).values(data).returning();

        await syncInterventionCash(tx, null, created[0], userId);

        return created;
    });

export const updateInterventionById = (id: number, data: UpdateIntervention, userId: number | null = null) =>
    db.transaction(async (tx) => {
        // La riga com'era prima, bloccata: la cassa distingue "entra adesso" da "c'era già" (vedi
        // `syncInterventionCash`), e due modifiche in parallelo non devono leggere lo stesso "prima".
        const [before] = await tx
            .select({
                settlement: interventionTable.settlement,
                paymentMethod: interventionTable.paymentMethod,
                price: interventionTable.price,
                technicianPrice: interventionTable.technicianPrice,
            })
            .from(interventionTable)
            .where(eq(interventionTable.id, id))
            .for("update");
        const updated = await tx.update(interventionTable).set(data).where(eq(interventionTable.id, id)).returning();

        if (updated.length > 0) {
            await syncInterventionCash(tx, before ?? null, updated[0], userId);
        }

        return updated;
    });

export const deleteInterventionById = (id: number) =>
    db.delete(interventionTable).where(eq(interventionTable.id, id)).returning();
