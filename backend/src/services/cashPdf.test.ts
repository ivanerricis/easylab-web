import { beforeEach, describe, expect, it, vi } from "vitest";

// Come in reportPdf.test.ts: pdfmake è finto, conta la definizione del documento che si costruisce.
const { createPdf } = vi.hoisted(() => ({ createPdf: vi.fn() }));

vi.mock("pdfmake", () => ({
    default: { addFonts: vi.fn(), createPdf, setUrlAccessPolicy: vi.fn(), setLocalAccessPolicy: vi.fn() },
}));

const { loadLogoDataUrl } = vi.hoisted(() => ({ loadLogoDataUrl: vi.fn<() => Promise<string | null>>() }));

vi.mock("./pdf/shared", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./pdf/shared")>();
    return { ...actual, loadLogoDataUrl };
});

import { createCashPdfBuffer, type CashPrintData } from "./cashPdf";

const fakeBuffer = Buffer.from("finto-pdf");

beforeEach(() => {
    vi.clearAllMocks();
    loadLogoDataUrl.mockResolvedValue(null);
    createPdf.mockImplementation(() => ({ getBuffer: vi.fn().mockResolvedValue(fakeBuffer) }));
});

const buildData = (overrides: Partial<CashPrintData> = {}): CashPrintData => ({
    labName: "Laboratorio Rossi",
    labEmail: "info@rossi.it",
    labAddress: "Via Roma 1",
    labPhone: "0123456789",
    rangeLabel: "Dal 1 mar 2026 al 31 mar 2026",
    openingBalance: 100,
    closingBalance: 1234.5,
    totals: {
        report: { amount: 60, count: 1 },
        intervention: { amount: 80, count: 1 },
        deposit: { amount: 1100, count: 1 },
        withdrawal: { amount: 105.5, count: 1 },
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
        {
            occurredAtLabel: "11/03/2026 10:30",
            kindLabel: "Prelievo",
            text: "Spesa #12",
            createdBy: "Tommaso",
            income: null,
            expense: 105.5,
            balance: 1094.5,
        },
    ],
    ...overrides,
});

const captureDoc = async (data: CashPrintData) => {
    await createCashPdfBuffer(data);

    return createPdf.mock.calls[0][0] as Record<string, unknown>;
};

const allTexts = (doc: unknown) => {
    const texts: string[] = [];

    JSON.stringify(doc, (_key, value: unknown) => {
        const cell = value as { text?: unknown } | null;

        if (cell && typeof cell === "object" && typeof cell.text === "string") {
            texts.push(cell.text);
        }

        return value;
    });

    return texts;
};

const euro = (value: number) =>
    new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        useGrouping: "always",
    }).format(value);

describe("createCashPdfBuffer", () => {
    it("restituisce il buffer di pdfmake", async () => {
        expect(await createCashPdfBuffer(buildData())).toBe(fakeBuffer);
    });

    it("ha titolo, periodo e il riquadro con saldo iniziale, entrate col dettaglio, uscite e saldo finale", async () => {
        const texts = allTexts(await captureDoc(buildData()));

        expect(texts).toContain("Resoconto di cassa");
        expect(texts).toContain("Dal 1 mar 2026 al 31 mar 2026");
        expect(texts).toContain("Saldo iniziale");
        expect(texts).toContain("Entrate");
        expect(texts).toContain(`report ${euro(60)}, interventi ${euro(80)}, aggiunte ${euro(1100)}`);
        expect(texts).toContain("Uscite (prelievi)");
        expect(texts).toContain("Saldo finale");
        expect(texts).toContain(euro(100));
        expect(texts).toContain(euro(1240));
        expect(texts).toContain(euro(105.5));
        expect(texts).toContain(euro(1234.5));
    });

    it("elenca i movimenti nell'ordine dato, con entrata e uscita nelle colonne giuste, e la riga dei totali", async () => {
        const texts = allTexts(await captureDoc(buildData()));

        expect(texts.indexOf("Fondo cassa")).toBeGreaterThan(-1);
        expect(texts.indexOf("Fondo cassa")).toBeLessThan(texts.indexOf("Spesa #12"));
        expect(texts).toEqual(expect.arrayContaining(["10/03/2026 09:00", "Aggiunta", "Prelievo", "Ivan", "Tommaso"]));
        expect(texts).toContain("Totale periodo");
        expect(texts).toContain(euro(1094.5));
    });

    it("non ha spazi per le firme", async () => {
        const texts = allTexts(await captureDoc(buildData()))
            .join(" ")
            .toLowerCase();

        expect(texts).not.toContain("firma");
    });

    it("numera le pagine", async () => {
        const doc = (await captureDoc(buildData())) as { footer?: (page: number, count: number) => { text: string } };

        expect(doc.footer?.(2, 5).text).toBe("Pagina 2 di 5");
    });

    it("senza movimenti lo dice, e senza periodo omette l'etichetta", async () => {
        const texts = allTexts(await captureDoc(buildData({ rows: [], rangeLabel: undefined })));

        expect(texts).toContain("Nessun movimento nel periodo");
        expect(texts).not.toContain("Dal 1 mar 2026 al 31 mar 2026");
    });

    it("mette il logo nell'intestazione se c'è", async () => {
        loadLogoDataUrl.mockResolvedValue("data:image/png;base64,AAAA");
        const doc = await captureDoc(buildData());

        expect(JSON.stringify(doc)).toContain("data:image/png;base64,AAAA");
    });
});
