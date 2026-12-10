import { findInvoiceConflict } from "../db/queries/invoice";
import { formatDayLabel } from "./formatting";

type SharedInvoiceFailure = { field: "invoiceNumber" | "invoiceDate"; message: string };

/**
 * Lo stesso numero di fattura su più interventi è la stessa fattura: va bene solo se sono dello
 * stesso cliente e con la stessa data di fattura. Vedi `findInvoiceConflict`.
 * `selfId` è l'intervento che si sta scrivendo (null alla creazione), escluso dal confronto.
 */
export const validateSharedInvoice = async (row: {
    selfId: number | null;
    customerId: number;
    settlement: string | null;
    invoiceNumber: string | null;
    invoiceDate: string | null;
}): Promise<SharedInvoiceFailure | null> => {
    if (row.settlement !== "invoiced" || !row.invoiceNumber || !row.invoiceDate) {
        return null;
    }

    const conflict = await findInvoiceConflict({
        excludeId: row.selfId,
        customerId: row.customerId,
        invoiceNumber: row.invoiceNumber,
        invoiceDate: row.invoiceDate,
    });

    if (!conflict) {
        return null;
    }

    const year = row.invoiceDate.slice(0, 4);
    const other = `intervento #${conflict.id}`;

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
