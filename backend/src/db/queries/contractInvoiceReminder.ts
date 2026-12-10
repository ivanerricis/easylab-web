import { and, eq, sql } from "drizzle-orm";
import { db } from "../index";
import { assistanceTable, contractInvoiceReminderTable, contractTable } from "../schema";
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

/** I promemoria già registrati, come chiavi `contratto|anniversario`. La tabella è piccola: una riga per contratto e anno. */
export const listSentInvoiceReminderKeys = async (): Promise<Set<string>> => {
    const rows = await db
        .select({
            contractId: contractInvoiceReminderTable.contractId,
            periodStart: contractInvoiceReminderTable.periodStart,
        })
        .from(contractInvoiceReminderTable);

    return new Set(rows.map((row) => `${row.contractId}|${row.periodStart}`));
};

/**
 * Registra il promemoria e dice se la riga l'ha scritta questa chiamata: come
 * `insertRentalBillingAlertIfMissing`, solo chi inserisce manda l'email.
 */
export const insertInvoiceReminderIfMissing = async (contractId: number, periodStart: string) => {
    const inserted = await db
        .insert(contractInvoiceReminderTable)
        .values({ contractId, periodStart })
        .onConflictDoNothing()
        .returning({ id: contractInvoiceReminderTable.id });

    return inserted.length > 0;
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
