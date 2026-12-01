import type { StatusColor } from "@/lib/statusColors";

/** Una voce della legenda: il colore della riga e cosa significa. */
export type StatusLegendItem = { color: StatusColor; label: string };

/**
 * Le legende dei colori delle righe colorate, una per tipo di riga. Stanno accanto alle funzioni
 * che calcolano il colore (`getInterventionRowColor`, `reportStatusColor`, `contractStatusColor`)
 * e il test `statusLegends.test.ts` controlla che ogni colore restituito da una funzione compaia
 * nella sua legenda: un colore nuovo senza spiegazione fa fallire il test.
 */
export const interventionLegend: StatusLegendItem[] = [
    { color: "red", label: "Programmato o da incassare" },
    { color: "blue", label: "Pagato, senza fattura" },
    { color: "yellow", label: "Da fatturare" },
    { color: "green", label: "Pagato e fatturato" },
];

export const reportLegend: StatusLegendItem[] = [
    { color: "red", label: "Aperto" },
    { color: "green", label: "Chiuso" },
];

export const contractLegend: StatusLegendItem[] = [
    { color: "green", label: "Attivo" },
    { color: "yellow", label: "Bozza" },
    { color: "red", label: "Scaduto o annullato" },
];
