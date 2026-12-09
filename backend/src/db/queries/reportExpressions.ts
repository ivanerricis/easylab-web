import { sql } from "drizzle-orm";
import { IssueTable, reportTable } from "../schema";

/**
 * Il problema del report: la descrizione scritta a mano se c'è, altrimenti l'etichetta del
 * difetto dal catalogo. Prima questa regola viveva solo in JS nella rotta della ricevuta
 * (`report.issueDescription?.trim() || report.issueName`): il resoconto PDF (`summaryPrint.ts`)
 * stampava invece sempre l'etichetta del catalogo, anche quando c'era una descrizione più
 * precisa (tipicamente col difetto "Altro", dove l'etichetta da sola non dice niente). Un'unica
 * espressione SQL, usata sia da `listReports` (il resoconto) sia da `getReportDetailById` (la
 * ricevuta), rende impossibile che le due tornino a dire cose diverse.
 */
export const issueTextExpr = sql<string>`coalesce(nullif(trim(${reportTable.issueDescription}), ''), ${IssueTable.description})`;
