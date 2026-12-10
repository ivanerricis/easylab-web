import { and, asc, eq, or, sql } from "drizzle-orm";
import { db } from "../index";
import { customerTable, interventionTable, reportTable } from "../schema";
import { customerName } from "./personName";

/** Dove sta la riga con la fattura: il numero è unico per anno tra report e interventi insieme. */
export type InvoiceRowKind = "report" | "intervention";

/**
 * Un'altra riga, report o intervento, con la stessa fattura (stesso numero nello stesso anno) ma di
 * un altro cliente o con un'altra data di fattura. Una fattura può coprire più righe (0055 per gli
 * interventi, 0064 anche per i report), purché siano dello stesso cliente e la data della fattura
 * sia la stessa: le date delle righe possono essere diverse. Così ogni gruppo resta una fattura
 * sola, anche per una futura tabella delle fatture.
 *
 * `exclude` è la riga che si sta scrivendo (tabella e id: gli id dei due elenchi si sovrappongono).
 */
export const findInvoiceConflict = async (invoice: {
    exclude: { kind: InvoiceRowKind; id: number } | null;
    customerId: number;
    invoiceNumber: string;
    invoiceDate: string;
}) => {
    const table = (kind: InvoiceRowKind) => (kind === "report" ? reportTable : interventionTable);

    const lookup = async (kind: InvoiceRowKind) => {
        const source = table(kind);
        const excluded = invoice.exclude?.kind === kind ? invoice.exclude.id : null;

        const [conflict] = await db
            .select({
                kind: sql<InvoiceRowKind>`${kind}::text`,
                id: source.id,
                customerId: source.customerId,
                customerName: customerName(),
                invoiceDate: source.invoiceDate,
            })
            .from(source)
            .innerJoin(customerTable, eq(customerTable.id, source.customerId))
            .where(
                and(
                    eq(source.invoiceNumber, invoice.invoiceNumber),
                    sql`date_part('year', ${source.invoiceDate}) = date_part('year', ${invoice.invoiceDate}::date)`,
                    excluded == null ? undefined : sql`${source.id} <> ${excluded}`,
                    or(
                        sql`${source.customerId} <> ${invoice.customerId}`,
                        sql`${source.invoiceDate} <> ${invoice.invoiceDate}::date`
                    )
                )
            )
            .orderBy(asc(source.id))
            .limit(1);

        // Senza righe conflict è undefined, anche se il tipo dell'array non lo dice.
        return (conflict as typeof conflict | undefined) ?? null;
    };

    // Prima gli interventi (come prima della 0064), poi i report.
    return (await lookup("intervention")) ?? (await lookup("report"));
};
