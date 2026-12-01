import type { StatusKey } from "@/lib/statusColors";

/**
 * Una voce della legenda: il significato (che dà il colore scelto dall'amministratore, vedi
 * `useStatusColors`) e la sua spiegazione. La legenda non ha colori propri: li prende dallo stesso
 * posto delle righe, quindi resta allineata anche dopo una modifica in Impostazioni > Tema.
 */
export type StatusLegendItem = { key: StatusKey; label: string };

/**
 * Le legende dei colori delle righe colorate, una per tipo di riga. Stanno accanto alle funzioni
 * che calcolano il significato (`getInterventionRowColor`, `reportStatusColor`, `contractStatusColor`)
 * e il test `statusLegends.test.ts` controlla che ogni significato restituito da una funzione compaia
 * nella sua legenda: uno nuovo senza spiegazione fa fallire il test.
 */
export const interventionLegend: StatusLegendItem[] = [
    { key: "intervention.unpaid", label: "Programmato o da incassare" },
    { key: "intervention.paidNoInvoice", label: "Pagato, senza fattura" },
    { key: "intervention.toInvoice", label: "Da fatturare" },
    { key: "intervention.invoiced", label: "Pagato e fatturato" },
];

export const reportLegend: StatusLegendItem[] = [
    { key: "report.open", label: "Aperto" },
    { key: "report.closed", label: "Chiuso" },
];

export const contractLegend: StatusLegendItem[] = [
    { key: "contract.active", label: "Attivo" },
    { key: "contract.draft", label: "Bozza" },
    { key: "contract.ended", label: "Scaduto o annullato" },
];
