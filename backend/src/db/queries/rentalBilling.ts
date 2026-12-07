import { sql } from "drizzle-orm";
import { db } from "../index";
import { rentalBillingAlertTable } from "../schema";

export type RentalBillingDue = {
    contractId: number;
    /** Il giorno della fattura (YYYY-MM-DD): la fine del periodo, fatturazione posticipata. */
    dueDate: string;
    /** Il primo giorno del periodo fatturato (YYYY-MM-DD). */
    periodStart: string;
    billingMonths: number;
    /** L'ultima fattura del contratto: la sua scadenza coincide con la fine del contratto. */
    isLast: boolean;
};

/**
 * Le scadenze di fatturazione dei noleggi attivi che cadono fra `today` e `today + leadDays`
 * (compresi) e non hanno ancora l'avviso.
 *
 * Le scadenze sono `start_date + k × billing_months` mesi, contate sempre dall'inizio (niente
 * deriva di fine mese: dal 31 gennaio, ogni mese, si fattura il 28 febbraio e poi il 31 marzo),
 * con l'aritmetica dei mesi di Postgres, la stessa della data di fine del contratto
 * (`db/queries/contract.ts`). Se la durata non è un multiplo del periodo, l'ultimo periodo è più
 * corto e si fattura alla fine del contratto: `least(…, term_months)`.
 *
 * Le scadenze già passate non si avvisano mai: un noleggio inserito oggi con inizio l'anno scorso
 * non deve mandare un'email per ogni periodo trascorso. Se il server resta spento per tutta la
 * finestra l'avviso salta, ed è il prezzo di questa regola.
 *
 * Contano solo i contratti `active`: una bozza non si fattura e uno annullato non più.
 */
export const listDueRentalBillings = async (today: string, leadDays: number): Promise<RentalBillingDue[]> => {
    const result = await db.execute<{
        contract_id: number;
        due_date: string;
        period_start: string;
        billing_months: number;
        is_last: boolean;
    }>(sql`
        SELECT p.contract_id, p.due_date::text AS due_date, p.period_start::text AS period_start,
               p.billing_months, p.is_last
        FROM (
            SELECT c.id AS contract_id,
                   c.billing_months,
                   (c.start_date + least(k * c.billing_months, c.term_months) * interval '1 month')::date AS due_date,
                   (c.start_date + (k - 1) * c.billing_months * interval '1 month')::date AS period_start,
                   k * c.billing_months >= c.term_months AS is_last
            FROM contract c
            CROSS JOIN LATERAL generate_series(1, ceil(c.term_months::numeric / c.billing_months)::int) AS k
            WHERE c.type = 'rental' AND c.status = 'active' AND c.billing_months IS NOT NULL
        ) p
        WHERE p.due_date >= ${today}::date
          AND p.due_date <= ${today}::date + ${leadDays}::int
          AND NOT EXISTS (
              SELECT 1 FROM rental_billing_alert a
              WHERE a.contract_id = p.contract_id AND a.due_date = p.due_date
          )
        ORDER BY p.due_date, p.contract_id
    `);

    return result.rows.map((row) => ({
        contractId: Number(row.contract_id),
        dueDate: row.due_date,
        periodStart: row.period_start,
        billingMonths: Number(row.billing_months),
        isLast: Boolean(row.is_last),
    }));
};

/**
 * Registra l'avviso e dice se la riga l'ha scritta questa chiamata: come `insertAlertIfMissing`
 * delle ore, solo chi inserisce manda l'email, anche con due controlli in parallelo.
 */
export const insertRentalBillingAlertIfMissing = async (contractId: number, dueDate: string) => {
    const inserted = await db
        .insert(rentalBillingAlertTable)
        .values({ contractId, dueDate })
        .onConflictDoNothing()
        .returning({ contractId: rentalBillingAlertTable.contractId });

    return inserted.length > 0;
};
