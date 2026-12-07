import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * pdfmake non va mai lasciato impaginare per davvero: qui interessa solo la definizione
 * di documento che i due generatori costruiscono, non il rendering. Si mocka l'intero
 * modulo e si intercetta l'argomento passato a `createPdf`.
 */
// `vi.mock` viene issato in cima al file: le funzioni finte devono nascere dentro
// `vi.hoisted`, altrimenti la fabbrica le referenzia prima che esistano.
const { createPdf, addFonts } = vi.hoisted(() => ({ createPdf: vi.fn(), addFonts: vi.fn() }));

vi.mock("pdfmake", () => ({
    default: { addFonts, createPdf, setUrlAccessPolicy: vi.fn(), setLocalAccessPolicy: vi.fn() },
}));

// Il logo si legge dal disco (vedi shared.test.ts): qui non deve mai toccarlo davvero.
const { loadLogoDataUrl } = vi.hoisted(() => ({
    loadLogoDataUrl: vi.fn<() => Promise<string | null>>(),
}));

vi.mock("./pdf/shared", async (importOriginal) => {
    const actual = await importOriginal<typeof import("./pdf/shared")>();
    return { ...actual, loadLogoDataUrl };
});

import { pdfStyles } from "./pdf/shared";
import { formatInterventionType } from "./interventionLabels";
import {
    createCustomerInterventionsPdfBuffer,
    createInterventionPdfBuffer,
    type CustomerInterventionSummaryItem,
    type CustomerInterventionsPrintData,
    type InterventionPrintData,
} from "./interventionPdf";

const fakeBuffer = Buffer.from("finto-pdf");

beforeEach(() => {
    vi.clearAllMocks();
    loadLogoDataUrl.mockResolvedValue(null);
    createPdf.mockImplementation(() => ({ getBuffer: vi.fn().mockResolvedValue(fakeBuffer) }));
});

const buildIntervention = (overrides: Partial<InterventionPrintData> = {}): InterventionPrintData => ({
    id: 42,
    labName: "Laboratorio Rossi",
    labEmail: "info@rossi.it",
    labAddress: "Via Roma 1",
    labPhone: "0123456789",
    customerName: "Mario Bianchi",
    customerPhone: "333123456",
    customerEmail: "mario@bianchi.it",
    collaboratorName: "Luigi Verdi",
    type: "customer_site",
    status: "completed",
    description: "Sostituita la scheda madre",
    problem: "Il PC non si accende",
    note: null,
    price: null,
    settlement: "not_due",
    paymentMethod: "non_paid",
    invoiceNumber: null,
    invoiceDate: null,
    interventionDateLabel: "10/09/2026",
    startTime: "09:00",
    endTime: "11:30",
    ...overrides,
});

const buildCustomerInterventions = (
    overrides: Partial<CustomerInterventionsPrintData> = {}
): CustomerInterventionsPrintData => ({
    customerId: 5,
    customerName: "Mario Bianchi",
    customerPhone: "333123456",
    customerEmail: "mario@bianchi.it",
    labName: "Laboratorio Rossi",
    labEmail: "info@rossi.it",
    labAddress: "Via Roma 1",
    labPhone: "0123456789",
    interventionCount: 1,
    interventions: [],
    ...overrides,
});

const buildInterventionSummary = (
    overrides: Partial<CustomerInterventionSummaryItem> = {}
): CustomerInterventionSummaryItem => ({
    id: 9,
    createdAtLabel: "01/01/2026",
    type: "material_delivery",
    status: "scheduled",
    description: "Consegnati due monitor",
    scheduleLabel: null,
    price: null,
    ...overrides,
});

/** Rigenera il PDF e restituisce la document definition passata a pdfmake, senza rumore fra i test. */
const captureInterventionDoc = async (intervention: InterventionPrintData) => {
    createPdf.mockClear();
    await createInterventionPdfBuffer(intervention);
    return createPdf.mock.calls[0][0] as Record<string, unknown>;
};

const captureCustomerInterventionsDoc = async (customer: CustomerInterventionsPrintData) => {
    createPdf.mockClear();
    await createCustomerInterventionsPdfBuffer(customer);
    return createPdf.mock.calls[0][0] as Record<string, unknown>;
};

describe("createInterventionPdfBuffer", () => {
    it("carica il logo del laboratorio e risolve nel buffer prodotto da pdfmake", async () => {
        loadLogoDataUrl.mockResolvedValue("data:image/png;base64,AAA=");

        const result = await createInterventionPdfBuffer(buildIntervention());

        expect(result).toBe(fakeBuffer);
        expect(loadLogoDataUrl).toHaveBeenCalledTimes(1);
        expect(createPdf).toHaveBeenCalledTimes(1);
    });

    it("passa a pdfmake una definizione A4 con gli stili condivisi e i dati dell'intervento", async () => {
        const intervention = buildIntervention();
        const doc = await captureInterventionDoc(intervention);

        expect(doc.pageSize).toBe("A4");
        expect(doc.styles).toBe(pdfStyles);
        expect(Array.isArray(doc.content)).toBe(true);

        const serialized = JSON.stringify(doc);
        expect(serialized).toContain(intervention.customerName);
        expect(serialized).toContain(`#${intervention.id}`);
    });

    it("mostra la sezione NOTE solo quando l'intervento ha effettivamente una nota", async () => {
        const senzaNota = JSON.stringify(await captureInterventionDoc(buildIntervention({ note: null })));
        const conNota = JSON.stringify(
            await captureInterventionDoc(buildIntervention({ note: "Richiamare il cliente lunedì" }))
        );

        expect(senzaNota).not.toContain("NOTE");
        expect(conNota).toContain("NOTE");
        expect(conNota).toContain("Richiamare il cliente lunedì");
    });

    it("mostra 'ORE TECNICI' solo per gli interventi in sede o da remoto, mai per la consegna materiale", async () => {
        const consegna = JSON.stringify(await captureInterventionDoc(buildIntervention({ type: "material_delivery" })));
        const sede = JSON.stringify(await captureInterventionDoc(buildIntervention({ type: "customer_site" })));
        const remoto = JSON.stringify(await captureInterventionDoc(buildIntervention({ type: "remote" })));

        expect(consegna).not.toContain("ORE TECNICI");
        expect(sede).toContain("ORE TECNICI");
        expect(remoto).toContain("ORE TECNICI");
    });

    it("calcola le ore lavorate solo quando l'orario di fine viene dopo quello di inizio", async () => {
        const orarioValido = JSON.stringify(
            await captureInterventionDoc(buildIntervention({ startTime: "09:00", endTime: "11:30" }))
        );
        const orarioInvertito = JSON.stringify(
            await captureInterventionDoc(buildIntervention({ startTime: "11:30", endTime: "09:00" }))
        );
        const orarioMancante = JSON.stringify(
            await captureInterventionDoc(buildIntervention({ startTime: null, endTime: null }))
        );

        expect(orarioValido).toContain("Ore lavorate");
        // 09:00 -> 11:30 sono 2,5 ore, con la virgola italiana al posto del punto.
        expect(orarioValido).toContain("2,50");
        expect(orarioInvertito).not.toContain("Ore lavorate");
        expect(orarioMancante).not.toContain("Ore lavorate");
    });

    it("mostra 'Problema riscontrato' solo quando l'intervento lo valorizza", async () => {
        const conProblema = JSON.stringify(
            await captureInterventionDoc(buildIntervention({ problem: "Non si accende" }))
        );
        const senzaProblema = JSON.stringify(await captureInterventionDoc(buildIntervention({ problem: null })));

        expect(conProblema).toContain("Problema riscontrato");
        expect(senzaProblema).not.toContain("Problema riscontrato");
    });

    it("mostra il prezzo solo quando è stato indicato", async () => {
        const conPrezzo = JSON.stringify(await captureInterventionDoc(buildIntervention({ price: 45 })));
        const senzaPrezzo = JSON.stringify(await captureInterventionDoc(buildIntervention({ price: null })));

        expect(conPrezzo).toContain("Prezzo");
        expect(conPrezzo).toContain("45,00");
        expect(senzaPrezzo).not.toContain("Prezzo");
    });

    it("mostra prezzo, pagamento e fattura solo quando ci sono", async () => {
        const activityRows = async (overrides: Partial<InterventionPrintData>) => {
            const doc = await captureInterventionDoc(buildIntervention(overrides));
            const section = (doc.content as { table: { body: { text?: string }[][] } }[])[2];
            return section.table.body;
        };
        const labelRow = (rows: { text?: string }[][], label: string) =>
            rows.find((row) => row.some((cell) => cell.text === label));

        const nonDovuto = await activityRows({ settlement: "not_due" });
        const pagatoCarta = await activityRows({ settlement: "paid", paymentMethod: "card", price: 45 });
        const daFatturare = await activityRows({ settlement: "to_invoice", paymentMethod: "non_paid" });

        // Le voci interne della chiusura non finiscono nel foglio del cliente.
        expect(labelRow(nonDovuto, "Pagamento")).toBeUndefined();
        expect(labelRow(nonDovuto, "Fattura")).toBeUndefined();
        expect(labelRow(pagatoCarta, "Prezzo")?.map((cell) => cell.text)).toEqual([
            "Prezzo",
            expect.stringContaining("45,00"),
            "Pagamento",
            "Carta",
        ]);
        expect(labelRow(daFatturare, "Pagamento")?.map((cell) => cell.text)).toEqual([
            "Pagamento",
            "Con la fattura",
            "Fattura",
            "Da emettere",
        ]);
    });

    it("mostra numero e data della fattura emessa", async () => {
        const doc = await captureInterventionDoc(
            buildIntervention({
                settlement: "invoiced",
                paymentMethod: "card",
                price: 80,
                invoiceNumber: "12",
                invoiceDate: "2026-12-03",
            })
        );
        const section = (doc.content as { table: { body: { text?: string }[][] } }[])[2];
        const row = section.table.body.find((cells) => cells.some((cell) => cell.text === "Fattura"));

        expect(row?.map((cell) => cell.text)).toEqual(["Fattura", "N. 12 del 03/12/2026", undefined, undefined]);
    });

    it('non mostra "Stato" nella ricevuta: chi firma sta chiudendo l\'intervento in quel momento, lo stato è implicito', async () => {
        const doc = await captureInterventionDoc(buildIntervention({ status: "completed" }));
        const activitySection = (doc.content as { table: { body: { text?: string }[][] } }[])[2];
        const rows = activitySection.table.body;

        expect(rows.some((row) => row.some((cell) => cell.text === "Stato"))).toBe(false);
        // "Tipologia" resta da sola sulla riga, sull'intera larghezza rimasta (colSpan: 3).
        const tipologiaRow = rows.find((row) => row.some((cell) => cell.text === "Tipologia"));
        expect(tipologiaRow?.map((cell) => cell.text)).toEqual([
            "Tipologia",
            formatInterventionType(buildIntervention().type),
            undefined,
            undefined,
        ]);
        expect((tipologiaRow?.[1] as { colSpan?: number }).colSpan).toBe(3);
        // Lo stato "Completato" non deve comparire da nessuna parte in questo documento.
        expect(JSON.stringify(doc)).not.toContain("Completato");
    });

    it("mostra sia la firma del tecnico sia quella del cliente", async () => {
        const serialized = JSON.stringify(await captureInterventionDoc(buildIntervention()));

        expect(serialized).toContain("Firma del tecnico");
        expect(serialized).toContain("Firma del cliente");
    });

    it("attiva il numero di pagina nel footer del documento", async () => {
        const doc = await captureInterventionDoc(buildIntervention());
        const footer = doc.footer as (currentPage: number, pageCount: number) => { text: string };

        expect(footer(2, 3).text).toBe("Pagina 2 di 3");
    });
});

describe("createCustomerInterventionsPdfBuffer", () => {
    it("carica il logo del laboratorio e risolve nel buffer prodotto da pdfmake", async () => {
        const result = await createCustomerInterventionsPdfBuffer(buildCustomerInterventions());

        expect(result).toBe(fakeBuffer);
        expect(loadLogoDataUrl).toHaveBeenCalledTimes(1);
    });

    it("include il nome del cliente e il conteggio interventi nell'intestazione", async () => {
        const customer = buildCustomerInterventions({ interventionCount: 3 });
        const serialized = JSON.stringify(await captureCustomerInterventionsDoc(customer));

        expect(serialized).toContain(customer.customerName);
        expect(serialized).toContain("3 interventi");
    });

    it("senza interventi mostra il messaggio di elenco vuoto invece di una tabella senza righe", async () => {
        const serialized = JSON.stringify(
            await captureCustomerInterventionsDoc(buildCustomerInterventions({ interventions: [] }))
        );

        expect(serialized).toContain("Nessun intervento disponibile");
    });

    it("con interventi elenca tipo, stato e descrizione di ciascuno", async () => {
        const serialized = JSON.stringify(
            await captureCustomerInterventionsDoc(
                buildCustomerInterventions({
                    interventions: [
                        buildInterventionSummary({
                            type: "material_delivery",
                            status: "scheduled",
                            description: "Consegnati due monitor",
                        }),
                    ],
                })
            )
        );

        expect(serialized).toContain("Consegna materiale");
        expect(serialized).toContain("Aperto");
        expect(serialized).toContain("Consegnati due monitor");
        expect(serialized).not.toContain("Nessun intervento disponibile");
    });

    it("nella variante collaboratore aggiunge la colonna del cliente e toglie l'email", async () => {
        const doc = await captureCustomerInterventionsDoc(
            buildCustomerInterventions({
                customerEmail: undefined,
                subjectLabel: "Collaboratore",
                showCustomerColumn: true,
                interventions: [buildInterventionSummary({ customerName: "Anna Verdi" })],
            })
        );
        const serialized = JSON.stringify(doc);
        const table = (doc.content as { table?: { widths: unknown[]; body: unknown[][] } }[])[2].table!;

        expect(serialized).toContain("Collaboratore #5");
        expect(serialized).toContain("Anna Verdi");
        expect(serialized).not.toContain("Email");
        expect(table.widths).toHaveLength(8);
        for (const row of table.body) {
            expect(row).toHaveLength(8);
        }
    });

    it("somma i prezzi degli interventi in una riga di totale, trattando quelli senza prezzo come 0", async () => {
        const doc = await captureCustomerInterventionsDoc(
            buildCustomerInterventions({
                interventions: [
                    buildInterventionSummary({ id: 1, price: 45 }),
                    buildInterventionSummary({ id: 2, price: null }),
                    buildInterventionSummary({ id: 3, price: 30.5 }),
                ],
            })
        );
        const table = (doc.content as { table?: { body: { text?: string }[][] } }[])[2].table!;
        const totalRow = table.body.find((row) => row.some((cell) => cell.text === "Totale complessivo"));

        expect(totalRow?.at(-1)?.text).toContain("75,50");
    });

    it("senza interventi non mostra la riga di totale", async () => {
        const serialized = JSON.stringify(
            await captureCustomerInterventionsDoc(buildCustomerInterventions({ interventions: [] }))
        );

        expect(serialized).not.toContain("Totale complessivo");
    });

    it("attiva il numero di pagina nel footer del documento", async () => {
        const doc = await captureCustomerInterventionsDoc(buildCustomerInterventions());
        const footer = doc.footer as (currentPage: number, pageCount: number) => { text: string };

        expect(footer(1, 4).text).toBe("Pagina 1 di 4");
    });
});
