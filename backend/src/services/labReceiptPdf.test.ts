import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Come in interventionPdf.test.ts: pdfmake viene mockato del tutto, l'unica cosa che
 * conta e' la document definition che i generatori costruiscono. `createLabReceiptPdfBuffer`
 * in particolare chiama `createPdf` più volte per misurare quanto contenuto entra in
 * pagina (vedi `planReceiptLayout` in labReceiptPdf.ts). Con l'impaginazione mockata l'hook di
 * misura (`pageBreakBefore`) non scatta da solo: `reportEndsAt` lo fa scattare dove serve al
 * test, e senza di lui ogni misura dice "non entra nel foglio". L'impaginazione vera sta in
 * `labReceiptPdf.render.test.ts`.
 */
// `vi.mock` viene issato in cima al file: le funzioni finte devono nascere dentro
// `vi.hoisted`, altrimenti la fabbrica le referenzia prima che esistano.
const { createPdf, addFonts } = vi.hoisted(() => ({ createPdf: vi.fn(), addFonts: vi.fn() }));

vi.mock("pdfmake", () => ({
    default: { addFonts, createPdf, setUrlAccessPolicy: vi.fn(), setLocalAccessPolicy: vi.fn() },
}));

const { loadLogoDataUrl } = vi.hoisted(() => ({
    loadLogoDataUrl: vi.fn<() => Promise<string | null>>(),
}));

vi.mock("./pdf/shared", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./pdf/shared")>();
    return { ...actual, loadLogoDataUrl };
});

import { pdfStyles } from "./pdf/shared";
import { createLabReceiptPdfBuffer, type LabReceiptData } from "./labReceiptPdf";

const fakeBuffer = Buffer.from("finto-pdf");

type MeasurableDoc = {
    content: { id?: string }[];
    pageBreakBefore: (node: { id?: string; startPosition?: { top: number; pageNumber: number } }) => boolean;
};

/**
 * Fa "finire" il contenuto a `top` punti dall'alto della prima pagina in ogni passata di misura,
 * come farebbe pdfmake chiamando l'hook sulla sentinella.
 */
const reportEndsAt = (top: number) => {
    createPdf.mockImplementation((doc: MeasurableDoc) => {
        const sentinel = doc.content.find((node) => node?.id === "receiptContentEnd");

        if (sentinel) {
            doc.pageBreakBefore({ ...sentinel, startPosition: { top, pageNumber: 1 } });
        }

        return { getBuffer: vi.fn().mockResolvedValue(fakeBuffer) };
    });
};

/** Il corpo dei valori nella definizione: quello del nome del cliente, che è sempre un valore. */
const customerNameFontSize = (doc: Record<string, unknown>, customerName: string) => {
    let fontSize: number | undefined;

    JSON.stringify(doc, (_key, value: unknown) => {
        const cell = value as { text?: unknown; style?: unknown; fontSize?: number } | null;

        if (cell && typeof cell === "object" && cell.text === customerName && cell.style === "value") {
            fontSize = cell.fontSize;
        }

        return value;
    });

    return fontSize;
};

beforeEach(() => {
    vi.clearAllMocks();
    loadLogoDataUrl.mockResolvedValue(null);
    createPdf.mockImplementation(() => ({ getBuffer: vi.fn().mockResolvedValue(fakeBuffer) }));
});

const buildReport = (overrides: Partial<LabReceiptData> = {}): LabReceiptData => ({
    id: 77,
    labName: "Laboratorio Rossi",
    labEmail: "info@rossi.it",
    labAddress: "Via Roma 1",
    labPhone: "0123456789",
    customerName: "Mario Bianchi",
    customerPhone: "333123456",
    deviceName: "iPhone 13",
    issueDescription: "Schermo rotto",
    serviceDescription: null,
    note: "Cliente disponibile solo la mattina",
    password: "1234",
    dataBackup: false,
    charger: false,
    alerted: false,
    paymentMethod: "non_paid",
    settlement: null,
    invoiceNumber: null,
    invoiceDate: null,
    totalPrice: 120,
    createdAtLabel: "10/09/2026",
    ...overrides,
});

const formatEuroLikeTheService = (value: number) =>
    new Intl.NumberFormat("it-IT", {
        style: "currency",
        currency: "EUR",
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
        useGrouping: "always",
    }).format(value);

/** Rigenera il PDF e restituisce SOLO la definizione finale (l'ultima chiamata a createPdf). */
const captureFinalReportDoc = async (report: LabReceiptData) => {
    createPdf.mockClear();
    await createLabReceiptPdfBuffer(report);
    const calls = createPdf.mock.calls;
    return calls[calls.length - 1][0] as Record<string, unknown>;
};

describe("createLabReceiptPdfBuffer", () => {
    it("carica il logo del laboratorio e risolve nel buffer prodotto da pdfmake", async () => {
        loadLogoDataUrl.mockResolvedValue("data:image/png;base64,AAA=");

        const result = await createLabReceiptPdfBuffer(buildReport());

        expect(result).toBe(fakeBuffer);
        expect(loadLogoDataUrl).toHaveBeenCalledTimes(1);
    });

    it("impagina due volte: una passata di misura e la definizione finale, entrambe A4 con gli stili condivisi", async () => {
        reportEndsAt(700);
        createPdf.mockClear();
        await createLabReceiptPdfBuffer(buildReport());

        // Prima erano tre: la seconda misura (la "sonda" sul padding) è diventata una costante.
        expect(createPdf).toHaveBeenCalledTimes(2);
        for (const [doc] of createPdf.mock.calls) {
            expect((doc as Record<string, unknown>).pageSize).toBe("A4");
            expect((doc as Record<string, unknown>).styles).toBe(pdfStyles);
        }
    });

    it("solo la passata di misura porta il nodo sentinella di fine contenuto", async () => {
        reportEndsAt(700);
        createPdf.mockClear();
        await createLabReceiptPdfBuffer(buildReport());

        const [misurazione, finale] = createPdf.mock.calls.map(([doc]) => JSON.stringify(doc));

        expect(misurazione).toContain("receiptContentEnd");
        expect(finale).not.toContain("receiptContentEnd");
    });

    it("lo spazio che avanza in fondo va sul padding, al costo fisso per punto", async () => {
        // 100 punti liberi meno uno di margine: 99 / 54 = 1,83 punti di padding in più, sotto il tetto.
        reportEndsAt(841.89 - 14 - 100);
        const doc = await captureFinalReportDoc(buildReport());
        const layout = (doc.content as { layout?: { paddingTop?: () => number } }[]).find(
            (node) => node.layout?.paddingTop
        )!.layout!;

        expect(layout.paddingTop!()).toBeCloseTo(2.5 + 99 / 54, 5);
    });

    it("se il testo non entra in un foglio lo riduce a gradini, e si ferma al primo che entra", async () => {
        let passes = 0;
        createPdf.mockImplementation((doc: MeasurableDoc) => {
            const sentinel = doc.content.find((node) => node?.id === "receiptContentEnd");

            // Le prime tre misure sbordano: righe a mano alte, poi basse al corpo pieno, poi a 10,5.
            if (sentinel) {
                passes += 1;
                doc.pageBreakBefore({ ...sentinel, startPosition: { top: 50, pageNumber: passes <= 3 ? 2 : 1 } });
            }

            return { getBuffer: vi.fn().mockResolvedValue(fakeBuffer) };
        });

        const report = buildReport();
        const doc = await captureFinalReportDoc(report);

        expect(passes).toBe(4);
        expect(customerNameFontSize(doc, report.customerName)).toBe(9.5);
    });

    it("se non entra nemmeno al corpo più piccolo stampa comunque, al minimo", async () => {
        const report = buildReport();
        const doc = await captureFinalReportDoc(report);

        // Cinque misure (tutte "non entra") e il PDF finale.
        expect(createPdf).toHaveBeenCalledTimes(6);
        expect(customerNameFontSize(doc, report.customerName)).toBe(8.5);
    });

    it("la definizione finale contiene i dati del cliente, del dispositivo e l'importo formattato in euro", async () => {
        const report = buildReport({ totalPrice: 45.5 });
        const serialized = JSON.stringify(await captureFinalReportDoc(report));

        expect(serialized).toContain(report.customerName);
        expect(serialized).toContain(report.deviceName);
        expect(serialized).toContain(`Intervento #${report.id}`);
        expect(serialized).toContain(formatEuroLikeTheService(45.5));
    });

    it("segna il riquadro AVVISATO con una spunta solo quando il report lo segnala", async () => {
        // La spunta e' un SVG (il Roboto dei PDF non ha il carattere ✓) e compare una sola volta:
        // il riquadro AVVISATO non e' duplicato come le altre sezioni stampate due volte sul foglio.
        // Prima ci si scriveva "Sì": ora nel documento non ce n'e' nessuno, con o senza avviso
        // (dataBackup e charger restano false in entrambi i casi).
        const nonAvvisato = JSON.stringify(await captureFinalReportDoc(buildReport({ alerted: false })));
        const avvisato = JSON.stringify(await captureFinalReportDoc(buildReport({ alerted: true })));

        const countCheck = (json: string) => (json.match(/M4\.5 12\.5l5 5 10-11/g) ?? []).length;
        const countSi = (json: string) => (json.match(/"text":"Sì"/g) ?? []).length;

        expect(countCheck(nonAvvisato)).toBe(0);
        expect(countCheck(avvisato)).toBe(1);
        expect(countSi(nonAvvisato)).toBe(0);
        expect(countSi(avvisato)).toBe(0);
    });
});

describe("riquadro PAGAMENTO della ricevuta", () => {
    it("ha quattro caselle (Contanti, Carta, Da fatturare, Fatturato) e segna quelle della chiusura e del pagamento", async () => {
        // Una voce segnata ha la scritta in grassetto, la spunta e lo sfondo; le altre nessuno dei tre.
        const marked = async (overrides: Partial<LabReceiptData>) => {
            const serialized = JSON.stringify(await captureFinalReportDoc(buildReport(overrides)));
            return ["Contanti", "Carta", "Da fatturare", "Fatturato"].filter((label) =>
                new RegExp(`"text":"${label}"[^}]*"bold":true`).test(serialized)
            );
        };

        expect(await marked({})).toEqual([]);
        // Aperto o non dovuto: niente di segnato, anche se il pagamento fosse rimasto.
        expect(await marked({ paymentMethod: "cash" })).toEqual([]);
        expect(await marked({ settlement: "not_due" })).toEqual([]);
        expect(await marked({ settlement: "paid", paymentMethod: "cash" })).toEqual(["Contanti"]);
        expect(await marked({ settlement: "paid", paymentMethod: "card" })).toEqual(["Carta"]);
        expect(await marked({ settlement: "to_invoice" })).toEqual(["Da fatturare"]);
        // Paga con la carta ma vuole la fattura: si segnano entrambi.
        expect(await marked({ settlement: "to_invoice", paymentMethod: "card" })).toEqual(["Carta", "Da fatturare"]);
        expect(await marked({ settlement: "invoiced", invoiceNumber: "12", invoiceDate: "2026-12-03" })).toEqual([
            "Fatturato",
        ]);
    });

    it("scrive «Fattura N. X del gg/mm/aaaa» solo sul report fatturato", async () => {
        const serialize = async (overrides: Partial<LabReceiptData>) =>
            JSON.stringify(await captureFinalReportDoc(buildReport(overrides)));

        expect(await serialize({ settlement: "invoiced", invoiceNumber: "12/A", invoiceDate: "2026-12-03" })).toContain(
            "Fattura N. 12/A del 03/12/2026"
        );
        expect(await serialize({ settlement: "to_invoice" })).not.toContain("Fattura N.");
        expect(await serialize({})).not.toContain("Fattura N.");
    });
});
