/**
 * `renderPdf` senza worker, per i test delle rotte: chiama il generatore PDF nello stesso thread,
 * così i `vi.mock` dei generatori del file di test restano quelli che la rotta usa davvero. Il
 * pool vero ha il suo test (`pdfPool.test.ts`).
 *
 * Import di namespace letti solo al momento della chiamata, non la tabella di `pdfWorker.ts`: un
 * file di test sostituisce di solito un modulo con le sole funzioni che usa, e leggere subito le
 * altre fallirebbe. Il `Record` tiene la tabella allineata ai tipi del worker.
 *
 * Uso: `vi.mock("../services/pdf/pdfPool", () => vi.importActual("../test/inlinePdfPool"));`
 */
import * as cashPdf from "../services/cashPdf";
import * as contractPdf from "../services/contractPdf";
import * as interventionPdf from "../services/interventionPdf";
import * as labReceiptPdf from "../services/labReceiptPdf";
import type { PdfKind } from "../services/pdf/pdfWorker";

type Render = (input: unknown) => Promise<Buffer>;

const renderers: Record<PdfKind, () => Render> = {
    intervention: () => interventionPdf.createInterventionPdfBuffer as Render,
    customerInterventions: () => interventionPdf.createCustomerInterventionsPdfBuffer as Render,
    labReceipt: () => labReceiptPdf.createLabReceiptPdfBuffer as Render,
    cash: () => cashPdf.createCashPdfBuffer as Render,
    contract: () => contractPdf.createContractPdfBuffer as Render,
    customerContracts: () => contractPdf.createCustomerContractsPdfBuffer as Render,
};

export const renderPdf = async (kind: PdfKind, data: unknown) => await renderers[kind]()(data);
