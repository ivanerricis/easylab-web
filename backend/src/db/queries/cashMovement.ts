import { and, asc, desc, eq, inArray, ne, or, sql, type SQL } from "drizzle-orm";
import { db } from "../index";
import {
    cashMovementTable,
    customerTable,
    deviceTable,
    interventionTable,
    IssueTable,
    userTable,
    type CashMovementKind,
} from "../schema";
import { ApiError } from "../../services/apiError";
import { formatInterventionType } from "../../services/interventionLabels";
import { takeUnpaginated, type UnpaginatedLimit } from "./pagination";
import { customerName } from "./personName";
import { containsText, matchesAllWords, parseIdSearch } from "./search";

export type CashTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** I due tipi che gli utenti scrivono a mano; gli altri due li scrive il backend (vedi `sync*Cash`). */
export type ManualCashKind = "deposit" | "withdrawal";

// ---------------------------------------------------------------------------------------------
// Chi entra in cassa
// ---------------------------------------------------------------------------------------------

/**
 * Solo i contanti contano: un intervento pagato con la carta, ancora aperto o da fatturare (il
 * pagamento non è ancora avvenuto) non entra in cassa. Vale anche per il laboratorio, dove
 * l'importo comprende il compenso del tecnico esterno (`technicianPrice`).
 */
export type InterventionCashState = {
    settlement: string | null;
    paymentMethod: string;
    price: number | null;
    technicianPrice?: number | null;
};

/** L'importo in cassa, in euro: prezzo più compenso del tecnico esterno. */
const cashAmountOf = (intervention: InterventionCashState) =>
    (intervention.price ?? 0) + (intervention.technicianPrice ?? 0);

/**
 * Pagato in contanti: contanti e fattura possono convivere (`to_invoice`, `invoiced`), ma lì il
 * pagamento non è ancora avvenuto, quindi non si incassa. Il prezzo positivo lo vuole già il
 * vincolo sul pagato, qui resta per non produrre mai un importo nullo (CHECK dell'importo).
 */
export const isInterventionInCash = (intervention: InterventionCashState) =>
    intervention.settlement === "paid" && intervention.paymentMethod === "cash" && cashAmountOf(intervention) > 0;

/**
 * Tiene allineata la cassa a un intervento appena scritto, nella stessa transazione della scrittura.
 * `before` è la riga com'era prima (null alla creazione), `after` com'è adesso: la differenza dice
 * cosa fare.
 * - non più idoneo: la riga di cassa si toglie;
 * - idoneo ora e non prima: nasce adesso, con la data di adesso e l'utente che l'ha fatto;
 * - idoneo prima e adesso: cambia solo l'importo, la data resta quella dell'incasso;
 * - idoneo prima e adesso ma senza riga: chiuso prima che esistesse la cassa (nessun riempimento: il
 *   saldo iniziale è un'aggiunta a mano), e ritoccarlo non lo porta in cassa.
 * L'importo è il prezzo più il compenso del tecnico esterno del laboratorio.
 */
export const syncInterventionCash = async (
    tx: CashTransaction,
    before: InterventionCashState | null,
    after: InterventionCashState & { id: number },
    userId: number | null
) => {
    if (!isInterventionInCash(after)) {
        await tx.delete(cashMovementTable).where(eq(cashMovementTable.interventionId, after.id));
        return;
    }

    const amountCents = cashAmountOf(after) * 100;

    if (before == null || !isInterventionInCash(before)) {
        await tx
            .insert(cashMovementTable)
            .values({ kind: "intervention", amountCents, interventionId: after.id, createdByUserId: userId })
            .onConflictDoUpdate({
                target: cashMovementTable.interventionId,
                set: { amountCents, updated_at: sql`now()` },
            });
        return;
    }

    await tx
        .update(cashMovementTable)
        .set({ amountCents })
        .where(and(eq(cashMovementTable.interventionId, after.id), ne(cashMovementTable.amountCents, amountCents)));
};

// ---------------------------------------------------------------------------------------------
// Lettura: lista con saldo progressivo e riepilogo
// ---------------------------------------------------------------------------------------------

/** L'importo con il segno: il prelievo toglie, tutto il resto aggiunge. */
const signedCents = sql<number>`(CASE WHEN ${cashMovementTable.kind} = 'withdrawal' THEN -${cashMovementTable.amountCents} ELSE ${cashMovementTable.amountCents} END)`;

const signedOf = (kind: CashMovementKind, amountCents: number) => (kind === "withdrawal" ? -amountCents : amountCents);

// I giorni si leggono nel fuso del laboratorio. Qui non si usa `onLocalDays` (timeZone.ts): quella
// confronta con l'ora UTC "senza fuso" pensata per le colonne `timestamp`, mentre `occurred_at` è
// `timestamptz`, e il confronto passerebbe dal fuso della sessione Postgres. `AT TIME ZONE` su un
// `timestamp` locale dà direttamente un `timestamptz`.
const localDayStart = (day: string, timeZone: string): SQL =>
    sql`(((${day}::date)::timestamp) AT TIME ZONE ${timeZone})`;

const localNextDayStart = (day: string, timeZone: string): SQL =>
    sql`(((${day}::date + 1)::timestamp) AT TIME ZONE ${timeZone})`;

/** "Fra il giorno `from` e il giorno `to` compresi", nel fuso del laboratorio. */
const periodCondition = (dateFrom: string | undefined, dateTo: string | undefined, timeZone: string) =>
    and(
        dateFrom ? sql`${cashMovementTable.occurredAt} >= ${localDayStart(dateFrom, timeZone)}` : undefined,
        dateTo ? sql`${cashMovementTable.occurredAt} < ${localNextDayStart(dateTo, timeZone)}` : undefined
    );

/**
 * Il saldo dopo ogni movimento, calcolato su TUTTI i movimenti prima di filtri e paginazione: il
 * saldo di una riga non cambia se si filtra o si cambia pagina. L'ordine è (data, id), lo stesso
 * dell'indice.
 */
const ledger = () =>
    db.$with("cash_ledger").as(
        db
            .select({
                id: cashMovementTable.id,
                balanceCents:
                    sql<number>`(sum(${signedCents}) over (order by ${cashMovementTable.occurredAt}, ${cashMovementTable.id} rows between unbounded preceding and current row))::float8`.as(
                        "balance_cents"
                    ),
            })
            .from(cashMovementTable)
    );

const customerNameExpr = customerName();

/** Il problema del laboratorio: il testo scritto a mano se c'è, altrimenti l'etichetta del difetto dal catalogo. */
const issueTextExpr = sql<
    string | null
>`coalesce(nullif(trim(${interventionTable.problem}), ''), ${IssueTable.description})`;

const selectCashRows = () => {
    const cte = ledger();

    return db
        .with(cte)
        .select({
            id: cashMovementTable.id,
            kind: cashMovementTable.kind,
            amountCents: cashMovementTable.amountCents,
            occurredAt: cashMovementTable.occurredAt,
            reason: cashMovementTable.reason,
            interventionId: cashMovementTable.interventionId,
            customer: customerNameExpr,
            deviceName: deviceTable.name,
            issueText: issueTextExpr,
            interventionType: interventionTable.type,
            interventionDescription: interventionTable.description,
            createdBy: userTable.username,
            balanceCents: cte.balanceCents,
            created_at: cashMovementTable.created_at,
            updated_at: cashMovementTable.updated_at,
        })
        .from(cashMovementTable)
        .innerJoin(cte, eq(cte.id, cashMovementTable.id))
        .leftJoin(interventionTable, eq(interventionTable.id, cashMovementTable.interventionId))
        .leftJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
        .leftJoin(deviceTable, eq(deviceTable.id, interventionTable.deviceId))
        .leftJoin(IssueTable, eq(IssueTable.id, interventionTable.issueId))
        .leftJoin(userTable, eq(userTable.id, cashMovementTable.createdByUserId));
};

type CashRow = Awaited<ReturnType<typeof selectCashRows>>[number];

/** La riga come la vede il client: importi in euro, descrizione breve dell'intervento. */
const toCashItem = (row: CashRow) => {
    let description: string | null = null;

    if (row.kind === "intervention") {
        // Il laboratorio si descrive con dispositivo e problema, come sulla ricevuta.
        description =
            row.interventionType === "lab"
                ? [row.deviceName, row.issueText].filter(Boolean).join(" - ") || null
                : row.interventionDescription?.trim() ||
                  (row.interventionType ? formatInterventionType(row.interventionType) : null);
    }

    return {
        id: row.id,
        kind: row.kind,
        amount: row.amountCents / 100,
        occurredAt: row.occurredAt,
        reason: row.reason,
        interventionId: row.interventionId,
        customer: row.customer ?? null,
        description,
        createdBy: row.createdBy ?? null,
        balance: Math.round(row.balanceCents) / 100,
        created_at: row.created_at,
        updated_at: row.updated_at,
    };
};

export type CashItem = ReturnType<typeof toCashItem>;

export const getCashMovementById = async (id: number): Promise<CashItem[]> =>
    (await selectCashRows().where(eq(cashMovementTable.id, id))).map(toCashItem);

type ListCashParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    sortOrder?: "asc" | "desc";
    kind?: CashMovementKind;
    dateFrom?: string;
    dateTo?: string;
    /** Il fuso in cui leggere `dateFrom`/`dateTo`. */
    timeZone: string;
    /** Tetto e comportamento senza paginazione: la stampa passa un tetto che rifiuta. */
    unpaginatedLimit?: UnpaginatedLimit;
};

export const listCashMovements = async ({
    page,
    pageSize,
    search,
    sortOrder = "desc",
    kind,
    dateFrom,
    dateTo,
    timeZone,
    unpaginatedLimit,
}: ListCashParams) => {
    const trimmedSearch = search?.trim();
    const pattern = `%${trimmedSearch ?? ""}%`;
    const idSearch = trimmedSearch ? parseIdSearch(trimmedSearch) : null;
    // Motivazione, cliente (anche "Mario Rossi" a parole sparse) e numeri: quello di riga o del
    // intervento a cui rimanda.
    const searchCondition = trimmedSearch
        ? or(
              idSearch != null ? eq(cashMovementTable.id, idSearch) : undefined,
              idSearch != null ? eq(cashMovementTable.interventionId, idSearch) : undefined,
              containsText(cashMovementTable.reason, pattern),
              containsText(customerTable.firstName, pattern),
              containsText(customerTable.lastName, pattern),
              containsText(customerTable.companyName, pattern),
              matchesAllWords(
                  [customerTable.companyName, customerTable.firstName, customerTable.lastName],
                  trimmedSearch
              )
          )
        : undefined;
    const whereClause = and(
        kind ? eq(cashMovementTable.kind, kind) : undefined,
        periodCondition(dateFrom, dateTo, timeZone),
        searchCondition
    );

    // L'id come ultimo criterio: movimenti con la stessa data non devono ripetere o saltare righe.
    const direction = sortOrder === "asc" ? asc : desc;
    const baseQuery = selectCashRows()
        .where(whereClause)
        .orderBy(direction(cashMovementTable.occurredAt), direction(cashMovementTable.id));

    if (page == null || pageSize == null) {
        return (await takeUnpaginated(baseQuery, "cash movements", unpaginatedLimit)).map(toCashItem);
    }

    // Il totale rifà solo i join che servono ai filtri (cliente per la ricerca): sono left join su
    // chiavi uniche, quindi non moltiplicano le righe.
    const [rows, totalCountRows] = await Promise.all([
        baseQuery.limit(pageSize).offset((page - 1) * pageSize),
        db
            .select({ total: sql<number>`count(*)` })
            .from(cashMovementTable)
            .leftJoin(interventionTable, eq(interventionTable.id, cashMovementTable.interventionId))
            .leftJoin(customerTable, eq(customerTable.id, interventionTable.customerId))
            .where(whereClause),
    ]);

    return { items: rows.map(toCashItem), totalItems: Number(totalCountRows[0]?.total ?? 0) };
};

type CashTotals = Record<CashMovementKind, { amount: number; count: number }>;

/**
 * Saldo attuale, saldo all'apertura e alla chiusura del periodo, e totali per tipo del periodo.
 * Tutto in euro. Senza `dateFrom` il saldo d'apertura è 0; senza `dateTo` quello di chiusura è
 * il saldo attuale.
 */
export const getCashSummary = async ({
    dateFrom,
    dateTo,
    timeZone,
}: {
    dateFrom?: string;
    dateTo?: string;
    timeZone: string;
}) => {
    const openingCondition = dateFrom
        ? sql`${cashMovementTable.occurredAt} < ${localDayStart(dateFrom, timeZone)}`
        : sql`false`;
    const closingCondition = dateTo
        ? sql`${cashMovementTable.occurredAt} < ${localNextDayStart(dateTo, timeZone)}`
        : sql`true`;

    const [[balances], totalRows] = await Promise.all([
        db
            .select({
                balance: sql<number>`coalesce(sum(${signedCents}), 0)::float8`,
                opening: sql<number>`coalesce(sum(${signedCents}) filter (where ${openingCondition}), 0)::float8`,
                closing: sql<number>`coalesce(sum(${signedCents}) filter (where ${closingCondition}), 0)::float8`,
            })
            .from(cashMovementTable),
        db
            .select({
                kind: cashMovementTable.kind,
                amount: sql<number>`coalesce(sum(${cashMovementTable.amountCents}), 0)::float8`,
                count: sql<number>`count(*)::int`,
            })
            .from(cashMovementTable)
            .where(periodCondition(dateFrom, dateTo, timeZone))
            .groupBy(cashMovementTable.kind),
    ]);

    const totals: CashTotals = {
        intervention: { amount: 0, count: 0 },
        deposit: { amount: 0, count: 0 },
        withdrawal: { amount: 0, count: 0 },
    };

    for (const row of totalRows) {
        totals[row.kind] = { amount: Number(row.amount) / 100, count: Number(row.count) };
    }

    return {
        balance: Number(balances.balance) / 100,
        openingBalance: Number(balances.opening) / 100,
        closingBalance: Number(balances.closing) / 100,
        totals,
    };
};

// ---------------------------------------------------------------------------------------------
// #numero nelle motivazioni
// ---------------------------------------------------------------------------------------------

/** I numeri degli interventi citati come `#123` nel testo, senza ripetizioni. */
export const extractInterventionRefs = (text: string): number[] => {
    // Fino a 10 cifre e non seguite da altre: oltre l'intero a 32 bit non è un intervento, e un
    // "numero" lunghissimo non va letto a pezzi.
    const matches = [...text.matchAll(/#(\d{1,10})(?!\d)/g)].map((match) => Number(match[1]));

    return [...new Set(matches)].filter((id) => id > 0);
};

/** Fra gli `ids` quelli che non sono un intervento. */
export const findMissingInterventionIds = async (ids: number[]) => {
    // Oltre l'intero a 32 bit il confronto con `id` darebbe errore invece di non trovare niente.
    const candidates = ids.filter((id) => Number.isSafeInteger(id) && id > 0 && id <= 2147483647);
    const found =
        candidates.length > 0
            ? await db
                  .select({ id: interventionTable.id })
                  .from(interventionTable)
                  .where(inArray(interventionTable.id, candidates))
            : [];
    const existing = new Set(found.map((row) => row.id));

    return ids.filter((id) => !existing.has(id));
};

const assertInterventionRefsExist = async (reason: string) => {
    const missing = await findMissingInterventionIds(extractInterventionRefs(reason));

    if (missing.length === 0) {
        return;
    }

    const list = missing.map((id) => `#${id}`).join(", ");

    throw new ApiError(
        missing.length === 1 ? `L'intervento ${list} non esiste.` : `Gli interventi ${list} non esistono.`,
        400
    );
};

// ---------------------------------------------------------------------------------------------
// Aggiunte e prelievi
// ---------------------------------------------------------------------------------------------

export type NewManualCash = { kind: ManualCashKind; amountCents: number; reason: string; occurredAt?: Date };
export type UpdateManualCash = Partial<NewManualCash>;

// Chiave arbitraria ma fissa del lock che mette in fila le scritture manuali: il controllo del saldo
// legge la somma di tutta la tabella, e due scritture in parallelo la leggerebbero entrambe vecchia.
const cashLockKey = 620_001;

const lockCash = (tx: CashTransaction) => tx.execute(sql`select pg_advisory_xact_lock(${cashLockKey}::bigint)`);

const readBalanceCents = async (tx: CashTransaction) => {
    const [row] = await tx
        .select({ balance: sql<number>`coalesce(sum(${signedCents}), 0)::float8` })
        .from(cashMovementTable);

    return Number(row?.balance ?? 0);
};

const euroFormatter = new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: "always",
});

/**
 * Il saldo non deve scendere sotto zero per colpa di un movimento manuale. Si rifiuta solo ciò che
 * lo peggiora: se il saldo fosse già negativo (un intervento riaperto ha tolto un incasso già speso),
 * correggere la motivazione di un movimento non deve restare bloccato.
 */
const assertEnoughCash = (currentCents: number, deltaCents: number) => {
    const afterCents = currentCents + deltaCents;

    if (afterCents < 0 && deltaCents < 0) {
        const balance = euroFormatter.format(currentCents / 100).replace(/\s/g, " ");

        throw new ApiError(`Non ci sono abbastanza contanti in cassa: il saldo attuale è ${balance}.`, 400);
    }
};

/** Un movimento automatico si cambia solo cambiando l'intervento da cui nasce. */
const assertManual = (kind: CashMovementKind) => {
    if (kind === "intervention") {
        throw new ApiError("Questo movimento si modifica dall'intervento", 409);
    }
};

export const createManualCashMovement = async (data: NewManualCash, userId: number | null) => {
    await assertInterventionRefsExist(data.reason);

    const id = await db.transaction(async (tx) => {
        await lockCash(tx);
        assertEnoughCash(await readBalanceCents(tx), signedOf(data.kind, data.amountCents));

        const [created] = await tx
            .insert(cashMovementTable)
            .values({
                kind: data.kind,
                amountCents: data.amountCents,
                reason: data.reason,
                createdByUserId: userId,
                ...(data.occurredAt ? { occurredAt: data.occurredAt } : {}),
            })
            .returning({ id: cashMovementTable.id });

        return created.id;
    });

    return getCashMovementById(id);
};

export const updateManualCashMovement = async (id: number, data: UpdateManualCash) => {
    if (data.reason !== undefined) {
        await assertInterventionRefsExist(data.reason);
    }

    const found = await db.transaction(async (tx) => {
        await lockCash(tx);

        const [row] = await tx.select().from(cashMovementTable).where(eq(cashMovementTable.id, id));

        if (!row) {
            return false;
        }

        assertManual(row.kind);

        const nextKind = data.kind ?? (row.kind as ManualCashKind);
        const nextAmountCents = data.amountCents ?? row.amountCents;

        assertEnoughCash(
            await readBalanceCents(tx),
            signedOf(nextKind, nextAmountCents) - signedOf(row.kind, row.amountCents)
        );

        await tx
            .update(cashMovementTable)
            .set({
                kind: nextKind,
                amountCents: nextAmountCents,
                ...(data.reason !== undefined ? { reason: data.reason } : {}),
                ...(data.occurredAt ? { occurredAt: data.occurredAt } : {}),
            })
            .where(eq(cashMovementTable.id, id));

        return true;
    });

    return found ? getCashMovementById(id) : [];
};

/** Restituisce la riga eliminata com'era (`[]` se non esiste), per il registro delle azioni. */
export const deleteManualCashMovement = async (id: number) => {
    const existing = await getCashMovementById(id);

    if (existing.length === 0) {
        return [];
    }

    const deleted = await db.transaction(async (tx) => {
        await lockCash(tx);

        const [row] = await tx.select().from(cashMovementTable).where(eq(cashMovementTable.id, id));

        if (!row) {
            return false;
        }

        assertManual(row.kind);
        // Togliere un'aggiunta toglie contanti, togliere un prelievo li rimette.
        assertEnoughCash(await readBalanceCents(tx), -signedOf(row.kind, row.amountCents));
        await tx.delete(cashMovementTable).where(eq(cashMovementTable.id, id));

        return true;
    });

    return deleted ? existing : [];
};
