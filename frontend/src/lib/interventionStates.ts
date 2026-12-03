import type { StatusKey } from "@/lib/statusColors";
import type { InterventionSettlement, PaymentMethod } from "@/types/dtos";

/**
 * Lo stato di un intervento come lo vede chi lo usa (0054): aperto, oppure la sua chiusura. È il
 * valore del controllo "Stato" nel modulo e del filtro "Stato" della tabella, e ne decide il colore.
 * Nel database "aperto" è `settlement` NULL (e `status` = `scheduled`).
 */
export type InterventionState = "open" | InterventionSettlement;

/** Lo stato di un intervento salvato. */
export const interventionStateOf = (row: { settlement: InterventionSettlement | null }): InterventionState =>
    row.settlement ?? "open";

/** La chiusura da mandare al server per uno stato scelto: aperto è `null`. */
export const settlementOfState = (state: InterventionState): InterventionSettlement | null =>
    state === "open" ? null : state;

export const interventionStateLabels: Record<InterventionState, string> = {
    open: "Aperto",
    paid: "Pagato",
    to_invoice: "Da fatturare",
    invoiced: "Fatturato",
    not_due: "Non dovuto",
    contract: "Completato (contratto)",
};

/**
 * Il significato di colore di ogni stato. Le chiavi sono quelle dei colori già salvati in
 * Impostazioni > Tema: "aperto" riusa `intervention.unpaid`, che prima voleva dire "programmato o
 * da incassare", cioè la stessa cosa.
 */
export const interventionStateColorKeys: Record<InterventionState, StatusKey> = {
    open: "intervention.unpaid",
    paid: "intervention.paidNoInvoice",
    to_invoice: "intervention.toInvoice",
    invoiced: "intervention.invoiced",
    not_due: "intervention.notDue",
    contract: "intervention.contract",
};

/** Le scelte del controllo "Stato": con un contratto solo aperto o completato col contratto. */
export const interventionStatesFor = (hasContract: boolean): InterventionState[] =>
    hasContract ? ["open", "contract"] : ["open", "paid", "to_invoice", "invoiced", "not_due"];

/** Tutti gli stati, nell'ordine del filtro della tabella e della legenda. */
export const allInterventionStates: InterventionState[] = [
    "open",
    "paid",
    "to_invoice",
    "invoiced",
    "not_due",
    "contract",
];

/** Gli stati in cui conta come si è pagato (e quindi, con contanti o carta, il prezzo). */
export const stateHasPayment = (state: InterventionState) =>
    state === "paid" || state === "to_invoice" || state === "invoiced";

/** Il prezzo c'è solo quando si è incassato sul posto, in contanti o con carta. */
export const stateHasPrice = (state: InterventionState, paymentMethod: PaymentMethod) =>
    stateHasPayment(state) && paymentMethod !== "non_paid";

/**
 * Come si è pagato, solo dove conta: un pagato dice contanti o carta, un da fatturare o fatturato
 * anche "Con la fattura" quando non si è incassato sul posto. Negli altri casi è vuoto. È la stessa
 * regola di `formatInterventionPayment` nel backend (CSV e PDF).
 */
export const formatInterventionPayment = (state: InterventionState, paymentMethod: PaymentMethod) => {
    if (!stateHasPayment(state)) {
        return "";
    }

    if (paymentMethod === "cash") {
        return "Contanti";
    }

    if (paymentMethod === "card") {
        return "Carta";
    }

    return "Con la fattura";
};

/** "N. 12 del 03/12/2026": la fattura emessa, nel dettaglio e nelle schede. */
export const formatInvoiceLine = (invoiceNumber: string, invoiceDate: string) =>
    `N. ${invoiceNumber} del ${invoiceDate.split("-").reverse().join("/")}`;
