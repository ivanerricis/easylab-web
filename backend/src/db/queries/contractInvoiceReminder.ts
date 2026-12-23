import { and, eq, isNotNull, sql } from "drizzle-orm";
import { db } from "../index";
import { assistanceTable, contractInvoiceReminderTable, contractTable } from "../schema";
import { reminderClaimMinutes } from "./rentalBilling";
import { resolvePackage } from "../../services/assistancePackages";

export type InvoiceableContract = {
    contractId: number;
    /** L'inizio del contratto (YYYY-MM-DD). */
    startDate: string;
    /** La data di fine (YYYY-MM-DD), con l'aritmetica dei mesi di Postgres come `contract.ts`. */
    endDate: string;
};

/**
 * I contratti di assistenza da considerare per il promemoria: salvati `active` e non ancora
 * scaduti (un contratto attivo la cui data di fine è oggi o prima è `expired`, vedi
 * `contractDerivedColumns` in `contract.ts`). Il calcolo dell'anniversario sta in
 * `services/contractInvoiceReminder.ts`, dove si può provare senza database.
 */
export const listActiveAssistanceContracts = async (today: string): Promise<InvoiceableContract[]> => {
    const endDate = sql<string>`((${contractTable.startDate} + ${contractTable.termMonths} * interval '1 month')::date)::text`;

    const rows = await db
        .select({ contractId: contractTable.id, startDate: contractTable.startDate, endDate })
        .from(contractTable)
        .where(
            and(
                eq(contractTable.type, "assistance"),
                eq(contractTable.status, "active"),
                sql`(${contractTable.startDate} + ${contractTable.termMonths} * interval '1 month')::date > ${today}::date`
            )
        );

    return rows;
};

/** I promemoria già conclusi, come chiavi `contratto|anniversario`. La tabella è piccola: una riga per contratto e anno. */
export const listSentInvoiceReminderKeys = async (): Promise<Set<string>> => {
    const rows = await db
        .select({
            contractId: contractInvoiceReminderTable.contractId,
            periodStart: contractInvoiceReminderTable.periodStart,
        })
        .from(contractInvoiceReminderTable)
        .where(isNotNull(contractInvoiceReminderTable.sentAt));

    return new Set(rows.map((row) => `${row.contractId}|${row.periodStart}`));
};

/** Prende in carico il promemoria, con la stessa regola di `claimRentalBillingAlert`. */
export const claimInvoiceReminder = async (contractId: number, periodStart: string) => {
    const table = contractInvoiceReminderTable;
    const claimed = await db
        .insert(table)
        .values({ contractId, periodStart })
        .onConflictDoUpdate({
            target: [table.contractId, table.periodStart],
            set: { createdAt: sql`now()` },
            setWhere: sql`${table.sentAt} IS NULL AND ${table.createdAt} < now() - make_interval(mins => ${reminderClaimMinutes})`,
        })
        .returning({ id: table.id });

    return claimed.length > 0;
};

export const markInvoiceReminderSent = async (contractId: number, periodStart: string) => {
    await db
        .update(contractInvoiceReminderTable)
        .set({ sentAt: sql`now()` })
        .where(
            and(
                eq(contractInvoiceReminderTable.contractId, contractId),
                eq(contractInvoiceReminderTable.periodStart, periodStart)
            )
        );
};

/** Il nome del pacchetto effettivo del contratto (`resolvePackage`), se c'è la riga `assistance`. */
export const getContractPackageName = async (contractId: number): Promise<string | null> => {
    const [row] = await db
        .select({
            package: assistanceTable.package,
            includedHours: assistanceTable.includedHours,
            priceCents: assistanceTable.priceCents,
            customPriority: assistanceTable.customPriority,
            customTypology: assistanceTable.customTypology,
            customCoveredTypes: assistanceTable.customCoveredTypes,
        })
        .from(assistanceTable)
        .where(eq(assistanceTable.contractId, contractId));

    return row ? resolvePackage(row).name : null;
};
