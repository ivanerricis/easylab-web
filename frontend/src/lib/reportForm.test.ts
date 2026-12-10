import { describe, expect, it, vi } from "vitest";
import { isCatchAllIssue } from "./issues";

const listCustomers = vi.fn();
const listDevices = vi.fn();
const listIssues = vi.fn();
const createReport = vi.fn();

vi.mock("@/lib/api", () => ({
    createReport: (payload: unknown) => createReport(payload) as Promise<unknown>,
    listCustomers: (params: unknown) => listCustomers(params) as Promise<unknown>,
    listDevices: () => listDevices() as Promise<unknown>,
    listIssues: () => listIssues() as Promise<unknown>,
}));

import {
    resolveReportReferences,
    submitNewReport,
    toReportSettlementFields,
    toReportUpdatePayload,
    validateReportSettlement,
} from "./reportForm";
import type { CreateReportSubmitValues } from "@/components/dialogs/create/createReportDialog";
import type { EditReportSubmitValues } from "@/components/dialogs/edit/editReportDialog";

const buildCreateValues = (overrides: Partial<CreateReportSubmitValues> = {}): CreateReportSubmitValues => ({
    customer: "Mario Rossi - 333 1234567",
    deviceType: "iPhone 13",
    issue: "Batteria non carica",
    issueDescription: null,
    password: "",
    notes: "",
    charger: true,
    dataBackup: false,
    customerId: 1,
    deviceId: 2,
    issueId: 3,
    ...overrides,
});

describe("isCatchAllIssue", () => {
    /**
     * È il riconoscimento su cui si regge tutta la regola: con "Altro" compare la casella
     * del problema, con qualunque altra voce no. Il catalogo lo gestisce l'utente dalla
     * pagina Difetti, quindi il testo può arrivare con maiuscole o spazi diversi.
     */
    it("riconosce la voce a prescindere da maiuscole e spazi", () => {
        for (const valore of ["Altro", "altro", "ALTRO", "  Altro  "]) {
            expect(isCatchAllIssue(valore), valore).toBe(true);
        }
    });

    it("non scambia per generica una voce che le somiglia", () => {
        for (const valore of ["Altro difetto", "Altri problemi", "", null, undefined]) {
            expect(isCatchAllIssue(valore), String(valore)).toBe(false);
        }
    });
});

describe("resolveReportReferences", () => {
    it("non chiama nessuna API quando il dialogo ha già risolto gli id", async () => {
        const risultato = await resolveReportReferences(buildCreateValues());

        expect(risultato).toEqual({ customerId: 1, deviceId: 2, issueId: 3, issueDescription: null });
        expect(listCustomers).not.toHaveBeenCalled();
        expect(listDevices).not.toHaveBeenCalled();
        expect(listIssues).not.toHaveBeenCalled();
    });

    /**
     * Il difetto si comporta come cliente e dispositivo: se non esiste in catalogo il
     * salvataggio si ferma. Prima da una pagina creava la voce da solo e dall'altra
     * ripiegava su "Altro", e nessuna delle due era una scelta consapevole.
     */
    it("rifiuta un difetto che non esiste in catalogo, senza crearlo", async () => {
        listIssues.mockResolvedValue([{ id: 3, description: "Batteria non carica" }]);

        await expect(
            resolveReportReferences(buildCreateValues({ issueId: null, issue: "Difetto inventato" }))
        ).rejects.toThrow(/difetto esistente/i);
    });

    it("risolve il difetto dal catalogo ignorando le maiuscole", async () => {
        listIssues.mockResolvedValue([{ id: 7, description: "Batteria non carica" }]);

        const risultato = await resolveReportReferences(
            buildCreateValues({ issueId: null, issue: "  batteria NON carica " })
        );

        expect(risultato.issueId).toBe(7);
    });

    it("porta avanti il problema scritto a mano così com'è", async () => {
        const risultato = await resolveReportReferences(
            buildCreateValues({ issue: "Altro", issueDescription: "Si spegne dopo 10 minuti" })
        );

        expect(risultato.issueDescription).toBe("Si spegne dopo 10 minuti");
    });
});

describe("submitNewReport", () => {
    /** La strada unica fra il dialogo e l'API: prima era una riga copiata in tre pagine. */
    it("crea il report con i riferimenti risolti e i testi ripuliti, e restituisce quello creato", async () => {
        createReport.mockResolvedValue({ id: 99 });

        const creato = await submitNewReport(
            buildCreateValues({ notes: " Graffio sul coperchio ", password: "  ", dataBackup: true })
        );

        expect(creato).toEqual({ id: 99 });
        expect(createReport).toHaveBeenCalledWith({
            customerId: 1,
            deviceId: 2,
            issueId: 3,
            issueDescription: null,
            note: "Graffio sul coperchio",
            password: null,
            dataBackup: true,
            charger: true,
        });
    });

    it("se un riferimento non esiste non crea niente e lascia l'errore al dialogo", async () => {
        createReport.mockClear();
        listDevices.mockResolvedValue([{ id: 2, name: "iPhone 13" }]);

        await expect(submitNewReport(buildCreateValues({ deviceId: null, deviceType: "Tostapane" }))).rejects.toThrow(
            /tipologia dispositivo esistente/i
        );
        expect(createReport).not.toHaveBeenCalled();
    });
});

describe("toReportUpdatePayload", () => {
    /**
     * Questo oggetto stava in tre copie identiche, una per ogni pagina da cui si modifica un
     * report, e nel payload dell'API i campi sono tutti facoltativi: dimenticarne uno in una
     * delle copie non rompeva la compilazione, il campo semplicemente non veniva salvato.
     * Il test elenca cosa deve arrivare all'API, `issueDescription` compreso.
     */
    it("porta all'API tutti i campi del report, problema riscontrato incluso", () => {
        const values: EditReportSubmitValues = {
            reportId: 5,
            customerId: 1,
            deviceId: 2,
            issueId: 3,
            collaboratorId: 4,
            technicianId: null,
            technicianPrice: 0,
            issueDescription: "Si spegne dopo 10 minuti",
            serviceDescription: "Sostituita batteria",
            note: "Richiamare il cliente",
            password: "1234",
            settlement: "invoiced",
            paymentMethod: "cash",
            internalPrice: 50,
            invoiceNumber: "12",
            invoiceDate: "2026-12-03",
            dataBackup: true,
            charger: false,
            alerted: true,
            pickedUp: true,
        };

        expect(toReportUpdatePayload(values)).toEqual({
            customerId: 1,
            deviceId: 2,
            issueId: 3,
            collaboratorId: 4,
            issueDescription: "Si spegne dopo 10 minuti",
            serviceDescription: "Sostituita batteria",
            note: "Richiamare il cliente",
            password: "1234",
            settlement: "invoiced",
            paymentMethod: "cash",
            dataBackup: true,
            charger: false,
            alerted: true,
            pickedUp: true,
            price: 50,
            invoiceNumber: "12",
            invoiceDate: "2026-12-03",
            technicianId: null,
            technicianPrice: 0,
        });
    });
});

describe("stato del report: validazione e campi da salvare", () => {
    const base = {
        state: "open" as const,
        paymentMethod: "non_paid" as const,
        price: "",
        invoiceNumber: "",
        invoiceDate: "",
        collaboratorId: "none",
    };

    it("un report aperto non chiede niente, nemmeno il collaboratore", () => {
        expect(validateReportSettlement(base)).toEqual({});
    });

    it("un report chiuso chiede il collaboratore", () => {
        for (const state of ["paid", "to_invoice", "invoiced", "not_due"] as const) {
            const errors = validateReportSettlement({
                ...base,
                state,
                paymentMethod: "cash",
                price: "10",
                invoiceNumber: "1",
                invoiceDate: "2026-12-03",
            });

            expect(errors).toEqual({ collaboratorId: expect.stringContaining("collaboratore") });
        }
    });

    it("Pagato chiede contanti o carta e un prezzo maggiore di zero", () => {
        const paid = { ...base, state: "paid" as const, collaboratorId: "4" };

        expect(validateReportSettlement(paid).paymentMethod).toBeDefined();
        expect(validateReportSettlement({ ...paid, paymentMethod: "card", price: "0" }).price).toBeDefined();
        expect(validateReportSettlement({ ...paid, paymentMethod: "card", price: "abc" }).price).toBeDefined();
        expect(validateReportSettlement({ ...paid, paymentMethod: "card", price: "12,50" })).toEqual({});
    });

    it("Da fatturare con la fattura non chiede il prezzo, con i contanti sì", () => {
        const toInvoice = { ...base, state: "to_invoice" as const, collaboratorId: "4" };

        expect(validateReportSettlement(toInvoice)).toEqual({});
        expect(validateReportSettlement({ ...toInvoice, paymentMethod: "cash" }).price).toBeDefined();
    });

    it("il prezzo interno facoltativo, se scritto, deve essere leggibile; con Non dovuto non si controlla", () => {
        const open = { ...base, price: "abc" };

        expect(validateReportSettlement(open).price).toBeDefined();
        expect(validateReportSettlement({ ...open, price: "-5" }).price).toBeDefined();
        expect(validateReportSettlement({ ...open, price: "12,50" })).toEqual({});
        expect(validateReportSettlement({ ...open, state: "not_due", collaboratorId: "4" })).toEqual({});
    });

    it("Fatturato chiede numero e data della fattura", () => {
        const invoiced = { ...base, state: "invoiced" as const, collaboratorId: "4" };

        expect(validateReportSettlement(invoiced)).toEqual({
            invoiceNumber: expect.any(String),
            invoiceDate: expect.any(String),
        });
        expect(
            validateReportSettlement({ ...invoiced, invoiceNumber: "x".repeat(31), invoiceDate: "2026-12-03" })
        ).toEqual({
            invoiceNumber: expect.stringContaining("30"),
        });
    });

    it("al salvataggio il prezzo interno resta, tranne con Non dovuto", () => {
        const filled = {
            paymentMethod: "card" as const,
            price: "12,5",
            invoiceNumber: " 7 ",
            invoiceDate: "2026-12-03",
        };

        expect(toReportSettlementFields({ ...filled, state: "open" })).toEqual({
            settlement: null,
            paymentMethod: "non_paid",
            internalPrice: 12.5,
            invoiceNumber: null,
            invoiceDate: null,
        });
        expect(toReportSettlementFields({ ...filled, state: "not_due" })).toMatchObject({
            settlement: "not_due",
            paymentMethod: "non_paid",
            internalPrice: 0,
        });
        expect(toReportSettlementFields({ ...filled, state: "paid" })).toEqual({
            settlement: "paid",
            paymentMethod: "card",
            internalPrice: 12.5,
            invoiceNumber: null,
            invoiceDate: null,
        });
        expect(toReportSettlementFields({ ...filled, state: "invoiced", paymentMethod: "non_paid" })).toEqual({
            settlement: "invoiced",
            paymentMethod: "non_paid",
            internalPrice: 12.5,
            invoiceNumber: "7",
            invoiceDate: "2026-12-03",
        });
        expect(toReportSettlementFields({ ...filled, state: "open", price: "" }).internalPrice).toBe(0);
    });
});
