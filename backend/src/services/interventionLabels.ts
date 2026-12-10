/**
 * Le etichette italiane di tipo e stato di un intervento.
 *
 * Stavano in `interventionPdf.ts`, che per servirle trascina dentro pdfmake: chi voleva solo
 * il nome di un tipo — l'email dell'intervento, l'esportazione CSV — si portava dietro il
 * generatore di PDF, e i test dei due si sono ritrovati a dover mockare `interventionPdf`
 * per non pagarne l'import. Qui non c'è nessuna dipendenza, e la mappa resta una sola per
 * PDF, email e CSV.
 */

// Ri-esportati e non ridichiarati: le due liste vivono una sola volta in `schema.ts` (vedi lì
// il perché), insieme alla colonna che le usa come `$type`. Prima erano riscritte identiche qui.
import type { InterventionSettlement, InterventionType, InterventionStatus, ReportPaymentMethod } from "../db/schema";
export type { InterventionType, InterventionStatus } from "../db/schema";

export const formatInterventionType = (value: InterventionType) => {
    if (value === "material_delivery") {
        return "Consegna materiale";
    }

    if (value === "customer_site") {
        return "Intervento in sede";
    }

    if (value === "lab") {
        return "Intervento in laboratorio";
    }

    return "Intervento da remoto";
};

const interventionStatusLabels: Record<InterventionStatus, string> = {
    // Il valore resta `scheduled`, ma vuol dire "aperto": non ancora fatto oppure non ancora saldato (0054).
    scheduled: "Aperto",
    completed: "Completato",
};

export const formatInterventionStatus = (value: InterventionStatus) => interventionStatusLabels[value] ?? value;

/** `YYYY-MM-DD` come `DD/MM/YYYY`, senza passare da `Date` e dal fuso orario. */
export const formatIsoDay = (day: string) => day.split("-").reverse().join("/");

// Le etichette della chiusura servono anche ai report (0064), che ne hanno quattro delle cinque:
// `ReportSettlement` è un sottoinsieme di `InterventionSettlement`, quindi le funzioni qui sotto
// valgono per entrambi senza una seconda copia.
const interventionSettlementLabels: Record<InterventionSettlement, string> = {
    paid: "Pagato",
    to_invoice: "Da fatturare",
    invoiced: "Fatturato",
    not_due: "Non dovuto",
    contract: "Completato (contratto)",
};

/** La chiusura, o "Aperto" per un intervento che non ne ha ancora una. */
export const formatInterventionSettlement = (value: InterventionSettlement | null) =>
    value == null ? "Aperto" : (interventionSettlementLabels[value] ?? value);

/**
 * Come si è pagato, solo dove conta: un pagato dice contanti o carta, un da fatturare o fatturato
 * anche "Con la fattura" quando non si è incassato sul posto. Negli altri casi è vuoto.
 */
export const formatInterventionPayment = (
    settlement: InterventionSettlement | null,
    paymentMethod: ReportPaymentMethod
) => {
    if (settlement !== "paid" && settlement !== "to_invoice" && settlement !== "invoiced") {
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
