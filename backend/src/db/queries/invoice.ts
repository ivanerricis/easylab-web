import { and, asc, eq, or, sql } from "drizzle-orm";
import { db } from "../index";
import { customerTable, interventionTable } from "../schema";
import { customerName } from "./personName";

/**
 * Un altro intervento (laboratorio compreso) con la stessa fattura (stesso numero nello stesso
 * anno) ma di un altro cliente o con un'altra data di fattura. Una fattura può coprire più
 * interventi (0055), purché siano dello stesso cliente e la data della fattura sia la stessa: le
 * date degli interventi possono essere diverse. Così ogni gruppo resta una fattura sola, anche per
 * una futura tabella delle fatture. Dalla 0066 i report non esistono più: c'è una tabella sola.
 *
 * `excludeId` è l'intervento che si sta scrivendo (null alla creazione).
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
