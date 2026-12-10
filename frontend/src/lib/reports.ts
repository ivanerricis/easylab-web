import { interventionStateColorKeys, interventionStateLabels, type InterventionState } from "@/lib/interventionStates";
import type { ReportSettlement } from "@/types/dtos";
import type { StatusKey } from "@/lib/statusColors";

/**
 * Lo stato di un report (0064): come per gli interventi aperto, oppure la sua chiusura, ma senza il
 * contratto. Etichette e colori sono gli stessi degli interventi (`lib/interventionStates.ts`): i report
 * usano le stesse chiavi del tema (`intervention.*`), quindi cambiare un colore in Impostazioni > Tema
 * lo cambia ovunque. Nel database "aperto" è `settlement` NULL.
 */
export type ReportState = Exclude<InterventionState, "contract">;

/** Le scelte del controllo "Stato" di un report, nell'ordine del filtro e della legenda. */
export const reportStates: ReportState[] = ["open", "paid", "to_invoice", "invoiced", "not_due"];

/** Lo stato di un report salvato. */
export const reportStateOf = (row: { settlement: ReportSettlement | null }): ReportState => row.settlement ?? "open";

export const formatReportStatus = (state: ReportState) => interventionStateLabels[state];

export const reportStatusColor = (state: ReportState): StatusKey => interventionStateColorKeys[state];

/**
 * Le voci del filtro "Stato" (più "Tutti gli stati", che `FilterSelect` aggiunge da sé): ogni stato
 * più "Chiusi", cioè qualunque chiusura. Non c'è una colonna con questi valori: derivano da
 * `settlement`. Le usano l'elenco report e le schede di cliente, collaboratore e tecnico.
 */
export const reportStatusOptions: { value: "open" | "closed" | ReportState; label: string }[] = [
    { value: "open", label: interventionStateLabels.open },
    { value: "closed", label: "Chiusi" },
    ...reportStates
        .filter((state) => state !== "open")
        .map((state) => ({
            value: state,
            label: interventionStateLabels[state],
        })),
];
