/**
 * Il lato worker di `pdfPool.ts`: impagina un PDF fuori dal thread principale.
 *
 * pdfmake è CPU pura e sincrona: una stampa costava da mezzo secondo a più di uno durante il
 * quale il server non rispondeva a nessun altro (stress test del 2026-12-16: due utenti che
 * stampano portavano la navigazione degli altri da 160 ms a 1,4 s). Qui gira in un
 * worker_thread, e il thread principale resta libero per le richieste.
 *
 * Le funzioni chiamate sono le stesse di sempre: ricevono già dati semplici (oggetti, stringhe,
 * Date) che passano dal structured clone, e non leggono il database. Il logo invece arriva col
 * job: la cache del logo e la sua invalidazione stanno nel thread principale (`logoManager.ts`),
 * e una seconda cache qui non saprebbe di un logo appena cambiato.
 */
import { createCashPdfBuffer } from "../cashPdf";
import { createContractPdfBuffer, createCustomerContractsPdfBuffer } from "../contractPdf";
import { createCustomerInterventionsPdfBuffer, createInterventionPdfBuffer } from "../interventionPdf";
import { createLabReceiptPdfBuffer } from "../labReceiptPdf";
import { setPdfLogoDataUrl } from "./shared";

export const pdfRenderers = {
    intervention: createInterventionPdfBuffer,
    customerInterventions: createCustomerInterventionsPdfBuffer,
    labReceipt: createLabReceiptPdfBuffer,
    cash: createCashPdfBuffer,
    contract: createContractPdfBuffer,
    customerContracts: createCustomerContractsPdfBuffer,
};

export type PdfKind = keyof typeof pdfRenderers;

export type PdfJob = {
    kind: PdfKind;
    data: unknown;
    logoDataUrl: string | null;
};

// Un worker esegue un job alla volta (piscina non ne sovrappone due sullo stesso thread), quindi
// impostare il logo prima di ogni job non può mescolare i loghi di due stampe.
const renderPdfJob = async ({ kind, data, logoDataUrl }: PdfJob): Promise<Uint8Array> => {
    const render = pdfRenderers[kind] as (input: unknown) => Promise<Uint8Array>;

    if (!render) {
        throw new Error(`Tipo di PDF sconosciuto: ${String(kind)}`);
    }

    setPdfLogoDataUrl(logoDataUrl);

    return await render(data);
};

export default renderPdfJob;
