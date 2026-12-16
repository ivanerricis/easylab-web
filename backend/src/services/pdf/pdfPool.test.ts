import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Il pool vero: worker_thread reale, pdfmake reale (caricato nel worker con ts-node). Qui si
 * controlla che il PDF arrivi integro dal worker e che il logo viaggi col job; quello che c'è
 * dentro ogni documento lo provano i test dei singoli generatori.
 *
 * Il primo job avvia il worker e carica pdfmake con i font: qualche secondo, da qui il timeout.
 */
vi.setConfig({ testTimeout: 60_000 });

const { loadLogoDataUrl } = vi.hoisted(() => ({ loadLogoDataUrl: vi.fn<() => Promise<string | null>>() }));

// Solo nel thread principale: il worker carica il modulo vero, e il logo lo riceve dal job.
vi.mock("./shared", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./shared")>();
    return { ...actual, loadLogoDataUrl };
});

import type { CashPrintData } from "../cashPdf";
import { destroyPdfPool, PdfQueueFullError, renderPdf } from "./pdfPool";

// Un PNG 1x1: basta perché pdfmake lo incorpori come immagine.
const onePixelPng =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=";

const cashData: CashPrintData = {
    labName: "Laboratorio Rossi",
    labEmail: "info@rossi.it",
    labAddress: "Via Roma 1",
    labPhone: "0123456789",
    rangeLabel: "Dal 1 mar 2026 al 31 mar 2026",
    openingBalance: 100,
    closingBalance: 1194.5,
    totals: {
        intervention: { amount: 0, count: 0 },
        deposit: { amount: 1100, count: 1 },
        withdrawal: { amount: 5.5, count: 1 },
    },
    rows: [
        {
            occurredAtLabel: "10/03/2026 09:00",
            kindLabel: "Aggiunta",
            text: "Fondo cassa",
            createdBy: "Ivan",
            income: 1100,
            expense: null,
            balance: 1200,
        },
    ],
};

const hasImage = (pdf: Buffer) => /\/Subtype\s*\/Image/.test(pdf.toString("latin1"));

beforeEach(() => {
    loadLogoDataUrl.mockReset();
});

afterAll(async () => {
    await destroyPdfPool();
});

describe("renderPdf", () => {
    it("impagina nel worker e restituisce un PDF completo", async () => {
        loadLogoDataUrl.mockResolvedValue(null);

        const pdf = await renderPdf("cash", cashData);

        expect(Buffer.isBuffer(pdf)).toBe(true);
        expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
        expect(pdf.subarray(-6).toString("latin1")).toContain("%%EOF");
        expect(hasImage(pdf)).toBe(false);
    });

    it("usa il logo letto nel thread principale, non una cache del worker", async () => {
        loadLogoDataUrl.mockResolvedValue(onePixelPng);
        expect(hasImage(await renderPdf("cash", cashData))).toBe(true);

        // Logo tolto: la stampa successiva, sullo stesso worker, non deve più averlo.
        loadLogoDataUrl.mockResolvedValue(null);
        expect(hasImage(await renderPdf("cash", cashData))).toBe(false);
    });

    it("un errore del generatore arriva al chiamante", async () => {
        loadLogoDataUrl.mockResolvedValue(null);

        await expect(renderPdf("cash", { ...cashData, rows: null } as unknown as CashPrintData)).rejects.toThrow();
    });

    it("con la coda piena risponde 503 invece di accodare", async () => {
        loadLogoDataUrl.mockResolvedValue(null);

        const results = await Promise.allSettled(Array.from({ length: 60 }, () => renderPdf("cash", cashData)));
        const rejected = results.filter((result) => result.status === "rejected");

        expect(rejected.length).toBeGreaterThan(0);
        for (const result of rejected) {
            const reason = (result as PromiseRejectedResult).reason;
            expect(reason).toBeInstanceOf(PdfQueueFullError);
            expect(reason.statusCode).toBe(503);
        }
    });
});
