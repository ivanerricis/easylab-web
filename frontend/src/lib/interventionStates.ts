import { invalidEuroAmountMessage, parseEuroAmount, wholeEurosOnlyMessage } from "@/lib/euroAmount";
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

/** Il numero di fattura massimo accettato dal server (`invoiceNumber` in `routes/interventions.ts` e `routes/reports.ts`). */
export const invoiceNumberMaxLength = 30;

/** I campi del modulo che dipendono dallo stato: gli stessi per interventi e report. */
export type SettlementFormValues = {
    state: InterventionState;
    paymentMethod: PaymentMethod;
    /** Il prezzo come testo, come arriva dal controllo. */
    price: string;
    invoiceNumber: string;
    /** YYYY-MM-DD. */
    invoiceDate: string;
};

export type SettlementFieldErrors = Partial<
    Record<"paymentMethod" | "price" | "invoiceNumber" | "invoiceDate", string>
>;

/**
 * Gli errori dei campi che dipendono dallo stato, uguali per interventi e report (e uguali a quelli
 * del server): un pagato chiede contanti o carta, con contanti o carta il prezzo è maggiore di zero,
 * un fatturato ha numero e data. Il prezzo di uno stato senza prezzo non si controlla: il server lo toglie.
 */
export const validateSettlementFields = (
    values: SettlementFormValues,
    {
        allowZeroPrice = false,
    }: {
        /** Un laboratorio con un tecnico esterno pagato: si può incassare solo il lavoro tecnico (come il server). */
        allowZeroPrice?: boolean;
    } = {}
): SettlementFieldErrors => {
    const errors: SettlementFieldErrors = {};
    const { state, paymentMethod } = values;

    if (state === "paid" && paymentMethod === "non_paid") {
        errors.paymentMethod = "Indica se è stato pagato in contanti o con carta";
    }

    if (stateHasPrice(state, paymentMethod)) {
        const price = parseEuroAmount(values.price);

        // Un prezzo illeggibile ha il suo messaggio: prima "12,50" in un campo numerico arrivava
        // vuoto e si salvava come nessun prezzo, senza che nessuno se ne accorgesse.
        if (price != null && !Number.isFinite(price)) {
            errors.price = invalidEuroAmountMessage;
        } else if (price != null && !Number.isInteger(price)) {
            errors.price = wholeEurosOnlyMessage;
        } else if (allowZeroPrice ? price == null || price < 0 : price == null || price <= 0) {
            errors.price = allowZeroPrice
                ? "Se il pagamento è in contanti o con carta, indica il prezzo (anche 0, se si incassa solo il lavoro tecnico)"
                : "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0";
        }
    }

    if (state === "invoiced") {
        if (values.invoiceNumber.trim() === "") {
            errors.invoiceNumber = "Il numero della fattura è obbligatorio";
        } else if (values.invoiceNumber.trim().length > invoiceNumberMaxLength) {
            errors.invoiceNumber = `Il numero della fattura può avere al massimo ${invoiceNumberMaxLength} caratteri`;
        }

        if (values.invoiceDate.trim() === "") {
            errors.invoiceDate = "La data della fattura è obbligatoria";
        }
    }

    return errors;
};

/**
 * I campi di chiusura da consegnare a chi salva, a modulo già validato: si manda solo ciò che lo
 * stato prevede (il server lo toglierebbe comunque, ma così il payload dice la stessa cosa del
 * modulo salvato). Il prezzo è `null` quando non c'è.
 */
export const toSettlementSubmitFields = (values: SettlementFormValues) => ({
    settlement: settlementOfState(values.state),
    price: stateHasPrice(values.state, values.paymentMethod) ? parseEuroAmount(values.price) : null,
    paymentMethod: stateHasPayment(values.state) ? values.paymentMethod : ("non_paid" as PaymentMethod),
    invoiceNumber: values.state === "invoiced" ? values.invoiceNumber.trim() || null : null,
    invoiceDate: values.state === "invoiced" ? values.invoiceDate || null : null,
});
