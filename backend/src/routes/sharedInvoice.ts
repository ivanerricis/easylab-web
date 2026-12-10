import { findInvoiceConflict, type InvoiceRowKind } from "../db/queries/invoice";
import { formatDayLabel } from "./formatting";

type SharedInvoiceFailure = { field: "invoiceNumber" | "invoiceDate"; message: string };

const kindLabel: Record<InvoiceRowKind, string> = { report: "report", intervention: "intervento" };

/**
 * Lo stesso numero di fattura su più righe, report e interventi insieme, è la stessa fattura: va
 * bene solo se sono dello stesso cliente e con la stessa data di fattura. Vedi `findInvoiceConflict`.
 * `self` è la riga che si sta scrivendo (`id` null alla creazione), esclusa dal confronto.
 */
export const validateSharedInvoice = async (row: {
    self: { kind: InvoiceRowKind; id: number | null };
    customerId: number;
    settlement: string | null;
    invoiceNumber: string | null;
    invoiceDate: string | null;
}): Promise<SharedInvoiceFailure | null> => {
    if (row.settlement !== "invoiced" || !row.invoiceNumber || !row.invoiceDate) {
        return null;
    }

    const conflict = await findInvoiceConflict({
        exclude: row.self.id == null ? null : { kind: row.self.kind, id: row.self.id },
        customerId: row.customerId,
        invoiceNumber: row.invoiceNumber,
        invoiceDate: row.invoiceDate,
    });

    if (!conflict) {
        return null;
    }

    const year = row.invoiceDate.slice(0, 4);
    const other = `${kindLabel[conflict.kind]} #${conflict.id}`;

    if (conflict.customerId !== row.customerId) {
        return {
            field: "invoiceNumber",
            message: `La fattura N. ${row.invoiceNumber} del ${year} è già di un altro cliente (${conflict.customerName}, ${other})`,
        };
    }

    return {
        field: "invoiceDate",
        message: `La fattura N. ${row.invoiceNumber} ha la data ${formatDayLabel(conflict.invoiceDate ?? row.invoiceDate)} su ${other}`,
    };
};
