import { and, asc, desc, eq, getTableColumns, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { union } from "drizzle-orm/pg-core";
import { db } from "../index";
import {
    collaboratorTable,
    customerDeviceTable,
    customerTable,
    interventionTable,
    type InterventionSettlement,
    type InterventionStatus,
    type InterventionType,
} from "../schema";
import type { NewIntervention, UpdateIntervention } from "../types";
import { takeUnpaginated, type UnpaginatedLimit } from "./pagination";
import { syncInterventionCash } from "./cashMovement";
import { customerName, customerNameOrDash, personName, personNameOrDash } from "./personName";
import { containsText, parseIdSearch } from "./search";
import { onLocalDays } from "./timeZone";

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
 * Gli id degli interventi che corrispondono alla ricerca libera: una query per tabella, unite,
 * come `matchingReportIds` in `report.ts` (lì il perché). Misure sul database di sviluppo
 * (8000 interventi, pagina + totale): "stampante" 84 → 50 ms, nessun risultato 140 → 1 ms.
 *
 * Tipo e stato non ci sono: nessuno dei due ha un indice che regga un `ILIKE '%…%'`, e la
 * pagina ha i due menù dedicati (`status` e `type`, confronti esatti più sotto). Problema e
 * note non sono mai stati fra i rami, e non hanno un indice trigram: aggiungerli vuol dire
 * aggiungere prima l'indice.
 */
const matchingInterventionIds = (search: string) => {
    const pattern = `%${search}%`;
    const idSearch = parseIdSearch(search);
    const interventionIds = () => db.select({ id: interventionTable.id }).from(interventionTable);

    return union(
        interventionIds().where(
            or(
                idSearch != null ? eq(interventionTable.id, idSearch) : undefined,
                containsText(interventionTable.description, pattern)
            )
        ),
        interventionIds()
            .innerJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
            .where(
                or(
                    containsText(customerTable.firstName, pattern),
                    containsText(customerTable.lastName, pattern),
                    containsText(customerTable.companyName, pattern),
                    containsText(customerTable.phoneNumber, pattern),
                    containsText(customerTable.phoneNumberSecondary, pattern)
                )
            ),
        interventionIds()
            .innerJoin(collaboratorTable, eq(collaboratorTable.id, interventionTable.collaboratorId))
            .where(
                or(
                    containsText(collaboratorTable.firstName, pattern),
                    containsText(collaboratorTable.lastName, pattern)
                )
            )
    );
};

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
    contractId,
    billing,
    sortBy = "createdAt",
    sortOrder = "desc",
    unpaginatedLimit,
    timeZone,
}: ListInterventionsParams) => {
    const trimmedSearch = search?.trim();
    const searchCondition = trimmedSearch
        ? inArray(interventionTable.id, matchingInterventionIds(trimmedSearch))
        : undefined;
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
    const orderByClause = sortOrder === "asc" ? asc(sortColumn) : desc(sortColumn);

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
            problem: includeFullText ? interventionTable.problem : sql<string | null>`null`,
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
            customer: customerSortExpr,
            customerPhone: sql<
                string | null
            >`coalesce(${customerTable.phoneNumber}, ${customerTable.phoneNumberSecondary})`,
            collaborator: personNameOrDash(collaboratorTable.firstName, collaboratorTable.lastName),
            createdAt: interventionTable.created_at,
            updatedAt: interventionTable.updated_at,
        })
        .from(interventionTable)
        .innerJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
        .innerJoin(collaboratorTable, eq(collaboratorTable.id, interventionTable.collaboratorId));

    if (page == null || pageSize == null) {
        return takeUnpaginated(baseQuery.where(whereClause).orderBy(orderByClause), "interventions", unpaginatedLimit);
    }

    /**
     * Il totale senza i join, come in `listReports`: `customer_id` e `collaborator_id` sono NOT
     * NULL con chiave esterna, quindi le due inner join non possono né scartare né duplicare
     * righe, e contare `intervention` da sola dà lo stesso numero leggendo una tabella invece di
     * tre. La ricerca guarda solo `intervention.id` (vedi `matchingInterventionIds`).
     */
    const countQuery = db
        .select({ total: sql<number>`count(*)` })
        .from(interventionTable)
        .where(whereClause);

    const [items, totalCountRows] = await Promise.all([
        baseQuery
            .where(whereClause)
            .orderBy(orderByClause)
            .limit(pageSize)
            .offset((page - 1) * pageSize),
        countQuery,
    ]);

    return {
        items,
        totalItems: Number(totalCountRows[0]?.total ?? 0),
    };
};

export const getInterventionStats = async () => {
    const [statusCountRows, toInvoiceRows] = await Promise.all([
        db
            .select({ status: interventionTable.status, count: sql<number>`count(*)::int` })
            .from(interventionTable)
            .groupBy(interventionTable.status),
        db
            .select({ count: sql<number>`count(*)::int` })
            .from(interventionTable)
            .where(toInvoiceCondition),
    ]);

    const countByStatus = new Map(statusCountRows.map((row) => [row.status, Number(row.count)]));

    return {
        scheduledCount: countByStatus.get("scheduled") ?? 0,
        completedCount: countByStatus.get("completed") ?? 0,
        toInvoiceCount: Number(toInvoiceRows[0]?.count ?? 0),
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
            deviceType: customerDeviceTable.type,
            deviceName: customerDeviceTable.name,
            deviceSerialNumber: customerDeviceTable.serialNumber,
            deviceModel: customerDeviceTable.model,
        })
        .from(interventionTable)
        .innerJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
        .innerJoin(collaboratorTable, eq(collaboratorTable.id, interventionTable.collaboratorId))
        .leftJoin(customerDeviceTable, eq(customerDeviceTable.id, interventionTable.customerDeviceId))
        .where(eq(interventionTable.id, id));

/**
 * Un altro intervento con la stessa fattura (stesso numero nello stesso anno) ma di un altro
 * cliente o con un'altra data di fattura. Una fattura può coprire più interventi (0055), purché
 * siano dello stesso cliente e la data della fattura sia la stessa: le date degli interventi
 * possono essere diverse. Così ogni gruppo resta una fattura sola, anche per una futura tabella
 * delle fatture.
 */
export const findInvoiceConflict = async (invoice: {
    excludeId: number | null;
    customerId: number;
    invoiceNumber: string;
    invoiceDate: string;
}) => {
    const [conflict] = await db
        .select({
            id: interventionTable.id,
            customerId: interventionTable.customerId,
            customerName: customerName(),
            invoiceDate: interventionTable.invoiceDate,
        })
        .from(interventionTable)
        .innerJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
        .where(
            and(
                eq(interventionTable.invoiceNumber, invoice.invoiceNumber),
                sql`date_part('year', ${interventionTable.invoiceDate}) = date_part('year', ${invoice.invoiceDate}::date)`,
                invoice.excludeId == null ? undefined : sql`${interventionTable.id} <> ${invoice.excludeId}`,
                or(
                    sql`${interventionTable.customerId} <> ${invoice.customerId}`,
                    sql`${interventionTable.invoiceDate} <> ${invoice.invoiceDate}::date`
                )
            )
        )
        .orderBy(asc(interventionTable.id))
        .limit(1);

    // Senza righe conflict è undefined, anche se il tipo dell'array non lo dice.
    return (conflict as typeof conflict | undefined) ?? null;
};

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
        // La riga com'era prima, bloccata: vedi `updateReportById`.
        const [before] = await tx
            .select({
                settlement: interventionTable.settlement,
                paymentMethod: interventionTable.paymentMethod,
                price: interventionTable.price,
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
