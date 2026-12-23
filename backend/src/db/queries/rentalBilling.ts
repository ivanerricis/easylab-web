import { and, eq, sql } from "drizzle-orm";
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
 * Il calendario di fatturazione dei noleggi attivi: una riga per scadenza (`contract_id`,
 * `due_date`, `period_start`, `billing_months`, `is_last`). È l'unico posto dove si calcolano le
 * date: l'avviso al fornitore (`listDueRentalBillings`) e la "prossima fatturazione" del dettaglio
 * (`getNextRentalBillingDate`) lo usano entrambi, così non possono divergere.
 *
 * Le scadenze sono `start_date + k × billing_months` mesi, contate sempre dall'inizio (niente
 * deriva di fine mese: dal 31 gennaio, ogni mese, si fattura il 28 febbraio e poi il 31 marzo),
 * con l'aritmetica dei mesi di Postgres, la stessa della data di fine del contratto
 * (`db/queries/contract.ts`). Se la durata non è un multiplo del periodo, l'ultimo periodo è più
 * corto e si fattura alla fine del contratto: `least(…, term_months)`.
 *
 * Contano solo i contratti `active`: una bozza non si fattura e uno annullato non più.
 */
const rentalBillingSchedule = sql`
    SELECT c.id AS contract_id,
           c.billing_months,
           (c.start_date + least(k * c.billing_months, c.term_months) * interval '1 month')::date AS due_date,
           (c.start_date + (k - 1) * c.billing_months * interval '1 month')::date AS period_start,
           k * c.billing_months >= c.term_months AS is_last
    FROM contract c
    CROSS JOIN LATERAL generate_series(1, ceil(c.term_months::numeric / c.billing_months)::int) AS k
    WHERE c.type = 'rental' AND c.status = 'active' AND c.billing_months IS NOT NULL
`;

/**
 * Le scadenze di fatturazione dei noleggi attivi che cadono fra `today` e `today + leadDays`
 * (compresi) e non hanno ancora un avviso concluso (`sent_at`).
 *
 * Le scadenze già passate senza riga non si avvisano mai: un noleggio inserito oggi con inizio
 * l'anno scorso non deve mandare un'email per ogni periodo trascorso. Se il server resta spento per
 * tutta la finestra l'avviso salta, ed è il prezzo di questa regola. Fa eccezione una scadenza
 * presa in carico e mai conclusa (riga senza `sent_at`): quella si ritenta anche se passata.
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
        FROM (${rentalBillingSchedule}) p
        WHERE p.due_date <= ${today}::date + ${leadDays}::int
          AND (
              p.due_date >= ${today}::date
              OR EXISTS (
                  SELECT 1 FROM rental_billing_alert u
                  WHERE u.contract_id = p.contract_id AND u.due_date = p.due_date AND u.sent_at IS NULL
              )
          )
          AND NOT EXISTS (
              SELECT 1 FROM rental_billing_alert a
              WHERE a.contract_id = p.contract_id AND a.due_date = p.due_date AND a.sent_at IS NOT NULL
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
 * La prossima data di fatturazione del noleggio (YYYY-MM-DD): la prima scadenza del calendario
 * da `today` in poi (oggi compreso), `null` se il contratto non è attivo o non ne ha più. Per un
 * contratto scaduto o annullato il calendario è vuoto o non lo contiene: nessun caso a parte.
 */
export const getNextRentalBillingDate = async (contractId: number, today: string): Promise<string | null> => {
    const result = await db.execute<{ due_date: string }>(sql`
        SELECT p.due_date::text AS due_date
        FROM (${rentalBillingSchedule}) p
        WHERE p.contract_id = ${contractId} AND p.due_date >= ${today}::date
        ORDER BY p.due_date
        LIMIT 1
    `);

    return result.rows[0]?.due_date ?? null;
};

/** Dopo quanti minuti una presa in carico non conclusa si considera persa (riavvio, errore). */
export const reminderClaimMinutes = 15;

/**
 * Prende in carico l'avviso e dice se tocca a questa chiamata mandarlo: la riga è nuova, oppure è
 * rimasta senza `sent_at` da più di `reminderClaimMinutes`. È un'istruzione sola, quindi anche con
 * due controlli in parallelo l'email parte una volta. Ora del database da entrambe le parti.
 */
export const claimRentalBillingAlert = async (contractId: number, dueDate: string) => {
    const table = rentalBillingAlertTable;
    const claimed = await db
        .insert(table)
        .values({ contractId, dueDate })
        .onConflictDoUpdate({
            target: [table.contractId, table.dueDate],
            set: { notifiedAt: sql`now()` },
            setWhere: sql`${table.sentAt} IS NULL AND ${table.notifiedAt} < now() - make_interval(mins => ${reminderClaimMinutes})`,
        })
        .returning({ contractId: table.contractId });

    return claimed.length > 0;
};

export const markRentalBillingAlertSent = async (contractId: number, dueDate: string) => {
    await db
        .update(rentalBillingAlertTable)
        .set({ sentAt: sql`now()` })
        .where(and(eq(rentalBillingAlertTable.contractId, contractId), eq(rentalBillingAlertTable.dueDate, dueDate)));
};
