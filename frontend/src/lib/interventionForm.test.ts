import { beforeEach, describe, expect, it, vi } from "vitest";

const createIntervention = vi.fn();
const updateIntervention = vi.fn();
const resolveCustomerId = vi.fn();

vi.mock("@/lib/api", () => ({
    createIntervention: (payload: unknown) => createIntervention(payload) as Promise<unknown>,
    updateIntervention: (...args: unknown[]) => updateIntervention(...args) as Promise<unknown>,
}));

vi.mock("@/lib/customerLookup", () => ({
    resolveCustomerId: (...args: unknown[]) => resolveCustomerId(...args) as Promise<unknown>,
}));

import {
    applyInterventionPatch,
    contractLinkWarning,
    emptyInterventionFormState,
    type InterventionFormState,
    submitInterventionUpdate,
    submitNewIntervention,
    toInterventionCreatePayload,
    toInterventionSubmitFields,
    toInterventionUpdatePayload,
    validateInterventionForm,
    isCollaboratorRequired,
} from "./interventionForm";

const shared = {
    type: "customer_site" as const,
    settlement: "paid" as const,
    description: "Sostituito cavo",
    problem: "Rete assente",
    note: "Richiamare lunedì",
    price: 80,
    paymentMethod: "cash" as const,
    invoiceNumber: null,
    invoiceDate: null,
    collaboratorId: 40,
    contractId: null,
    customerDeviceId: null,
    interventionDate: "2026-09-10",
    startTime: "09:00",
    endTime: "10:15",
    // I campi del laboratorio: vuoti sugli altri tipi.
    deviceId: null,
    issueId: null,
    password: null,
    dataBackup: false,
    charger: false,
    alerted: false,
    pickedUp: false,
    technicianId: null,
    technicianPrice: null,
};

describe("interventionForm", () => {
    /**
     * La nota era il campo che le pagine dimenticavano: il dialogo la raccoglieva e il
     * salvataggio non la mandava. Qui si verifica che ogni campo del dialogo arrivi all'API.
     */
    it("in creazione passa tutti i campi del dialogo, nota compresa, con il cliente risolto", () => {
        expect(toInterventionCreatePayload({ ...shared, customer: "Mario Rossi - 333", customerId: null }, 30)).toEqual(
            { ...shared, customerId: 30 }
        );
    });

    it("in modifica passa tutti i campi del dialogo, nota compresa", () => {
        expect(toInterventionUpdatePayload({ ...shared, interventionId: 9 })).toEqual(shared);
    });

    it("non manda mai status, paid, toInvoice né invoiced: il corpo del server è strict", () => {
        const payload = toInterventionCreatePayload({ ...shared, customer: "Mario", customerId: null }, 30);

        for (const legacy of ["status", "paid", "toInvoice", "invoiced"]) {
            expect(payload).not.toHaveProperty(legacy);
        }
    });

    it("passa la fattura a creazione e modifica", () => {
        const invoiced = { ...shared, settlement: "invoiced" as const, invoiceNumber: "12", invoiceDate: "2026-09-11" };

        expect(toInterventionCreatePayload({ ...invoiced, customer: "Mario", customerId: null }, 30)).toMatchObject({
            settlement: "invoiced",
            invoiceNumber: "12",
            invoiceDate: "2026-09-11",
        });
        expect(toInterventionUpdatePayload({ ...invoiced, interventionId: 9 }).invoiceNumber).toBe("12");

        const form = {
            ...emptyInterventionFormState("2026-09-10"),
            collaboratorId: "40",
            state: "invoiced" as const,
            paymentMethod: "cash" as const,
            price: "80",
            invoiceNumber: " 12 ",
            invoiceDate: "2026-09-11",
        };
        expect(toInterventionSubmitFields(form)).toMatchObject({
            settlement: "invoiced",
            invoiceNumber: "12",
            invoiceDate: "2026-09-11",
            price: 80,
        });
    });

    it("una nota tolta arriva come null, così il server la cancella", () => {
        expect(toInterventionUpdatePayload({ ...shared, interventionId: 9, note: null }).note).toBeNull();
    });
});

describe("submitInterventionUpdate", () => {
    const values = { ...shared, interventionId: 9 };

    beforeEach(() => {
        updateIntervention.mockReset();
    });

    it("manda solo i campi cambiati, così non annulla quello che un altro ha salvato nel frattempo", async () => {
        await submitInterventionUpdate({ ...values, saved: { ...shared, note: "Vecchia" } });

        expect(updateIntervention).toHaveBeenCalledExactlyOnceWith(9, { note: shared.note });
    });

    it("stato, prezzo e fattura vanno insieme", async () => {
        await submitInterventionUpdate({ ...values, saved: { ...shared, price: 50 } });

        expect(updateIntervention).toHaveBeenCalledExactlyOnceWith(9, {
            settlement: "paid",
            paymentMethod: "cash",
            price: 80,
            invoiceNumber: null,
            invoiceDate: null,
        });
    });

    it("con un altro tipo manda tutto il modulo", async () => {
        await submitInterventionUpdate({ ...values, saved: { ...shared, type: "remote" } });

        expect(updateIntervention).toHaveBeenCalledExactlyOnceWith(9, toInterventionUpdatePayload(values));
    });

    it("senza modifiche non chiama il server", async () => {
        // Contratto e dispositivo non toccati arrivano come `undefined`, vedi il dialogo di modifica.
        await submitInterventionUpdate({
            ...values,
            contractId: undefined,
            customerDeviceId: undefined,
            saved: { ...shared, contractId: 4 },
        });

        expect(updateIntervention).not.toHaveBeenCalled();
    });
});

/** Il modulo condiviso dai dialoghi di creazione e modifica dell'intervento. */
describe("validateInterventionForm / toInterventionSubmitFields", () => {
    const filled = {
        ...emptyInterventionFormState("2026-09-10"),
        type: "customer_site" as const,
        state: "paid" as const,
        paymentMethod: "cash" as const,
        description: "  Sostituito cavo  ",
        problem: "Rete assente",
        collaboratorId: "40",
        startTime: "09:00",
        endTime: "10:15",
        price: "80",
    };

    it("un modulo completo non ha errori", () => {
        expect(validateInterventionForm(filled)).toEqual({});
    });

    it("dà tutti gli errori insieme, ciascuno sul suo campo", () => {
        expect(validateInterventionForm({ ...filled, collaboratorId: "", price: "0", problem: "" })).toEqual({
            collaboratorId: "Seleziona un collaboratore",
            price: "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0",
            problem: "Indica il problema riscontrato",
        });
    });

    /** Prima "12,50" arrivava vuoto dal campo numerico e si salvava come nessun prezzo. */
    it("legge il prezzo con la virgola e segnala quello illeggibile invece di scartarlo", () => {
        // Il server accetta solo euro interi: lo si dice qui, non con un errore al salvataggio.
        expect(validateInterventionForm({ ...filled, price: "12,50" })).toEqual({
            price: "Solo euro interi, senza centesimi",
        });
        expect(validateInterventionForm({ ...filled, price: "12,00" })).toEqual({});
        expect(toInterventionSubmitFields({ ...filled, price: "12,00" }).price).toBe(12);
        expect(validateInterventionForm({ ...filled, price: "12,5 euro" })).toEqual({ price: "Importo non valido" });
    });

    it("Pagato chiede contanti o carta, e il prezzo solo se c'è l'incasso", () => {
        expect(validateInterventionForm({ ...filled, paymentMethod: "non_paid", price: "" })).toEqual({
            paymentMethod: "Indica se è stato pagato in contanti o con carta",
        });
        // Da fatturare "con la fattura": niente prezzo da chiedere.
        expect(
            validateInterventionForm({ ...filled, state: "to_invoice", paymentMethod: "non_paid", price: "" })
        ).toEqual({});
        expect(validateInterventionForm({ ...filled, state: "to_invoice", paymentMethod: "card", price: "" })).toEqual({
            price: "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0",
        });
    });

    it("Fatturato chiede numero e data della fattura", () => {
        const invoiced = { ...filled, state: "invoiced" as const };

        expect(validateInterventionForm(invoiced)).toEqual({
            invoiceNumber: "Il numero della fattura è obbligatorio",
            invoiceDate: "La data della fattura è obbligatoria",
        });
        expect(validateInterventionForm({ ...invoiced, invoiceNumber: "12", invoiceDate: "2026-09-11" })).toEqual({});
        expect(
            validateInterventionForm({ ...invoiced, invoiceNumber: "x".repeat(31), invoiceDate: "2026-09-11" })
        ).toHaveProperty("invoiceNumber");
    });

    it("orari e assistenza effettuata sono obbligatori con qualunque stato diverso da Aperto", () => {
        const incomplete = { ...filled, description: "", startTime: "", endTime: "" };

        expect(validateInterventionForm({ ...incomplete, state: "open" })).toEqual({});
        expect(validateInterventionForm({ ...incomplete, state: "not_due" })).toHaveProperty("description");
        expect(validateInterventionForm({ ...incomplete, description: "ok", state: "paid" })).toHaveProperty(
            "startTime"
        );
    });

    it("cambiare stato non cancella i valori; il payload porta solo ciò che lo stato prevede", () => {
        const withInvoice = { ...filled, invoiceNumber: "12", invoiceDate: "2026-09-11" };

        // Nel modulo restano, nel payload di Pagato non ci sono.
        expect(toInterventionSubmitFields(withInvoice)).toMatchObject({
            settlement: "paid",
            invoiceNumber: null,
            invoiceDate: null,
        });
        expect(toInterventionSubmitFields({ ...withInvoice, state: "open" })).toMatchObject({
            settlement: null,
            paymentMethod: "non_paid",
            price: null,
        });
        expect(toInterventionSubmitFields({ ...filled, state: "to_invoice", paymentMethod: "non_paid" })).toMatchObject(
            {
                settlement: "to_invoice",
                paymentMethod: "non_paid",
                price: null,
            }
        );
    });

    it("converte i campi di testo e toglie problema e orari a una consegna materiale", () => {
        expect(toInterventionSubmitFields(filled)).toMatchObject({
            description: "Sostituito cavo",
            price: 80,
            collaboratorId: 40,
            startTime: "09:00",
        });
        expect(toInterventionSubmitFields({ ...filled, type: "material_delivery", price: "" })).toMatchObject({
            problem: null,
            startTime: null,
            endTime: null,
            price: null,
        });
    });
});

describe("applyInterventionPatch", () => {
    const base: InterventionFormState = { ...emptyInterventionFormState("2026-09-10"), type: "customer_site" };

    it("collegando un contratto da Non dovuto passa a contratto; da Aperto resta Aperto", () => {
        expect(applyInterventionPatch({ ...base, state: "not_due" }, { contractId: "5" }).state).toBe("contract");
        expect(applyInterventionPatch(base, { contractId: "5" }).state).toBe("open");
    });

    it("togliendo il contratto da «contratto» si torna Aperto", () => {
        expect(applyInterventionPatch({ ...base, state: "contract", contractId: "5" }, { contractId: "" }).state).toBe(
            "open"
        );
    });

    it("lo stato esplicito (conferma dell'avviso) ha la precedenza", () => {
        expect(
            applyInterventionPatch({ ...base, state: "paid" }, { contractId: "5", state: "contract" })
        ).toMatchObject({ contractId: "5", state: "contract" });
    });

    it("un tipo senza contratto toglie il contratto e lo stato «contratto», ma non il dispositivo", () => {
        const linked: InterventionFormState = { ...base, state: "contract", contractId: "5", customerDeviceId: "2" };

        expect(applyInterventionPatch(linked, { type: "material_delivery" })).toMatchObject({
            contractId: "",
            customerDeviceId: "2",
            state: "open",
        });
    });

    it("il laboratorio toglie il dispositivo del cliente", () => {
        const linked: InterventionFormState = { ...base, customerDeviceId: "2" };

        expect(applyInterventionPatch(linked, { type: "lab" }).customerDeviceId).toBe("");
    });
});

describe("contractLinkWarning", () => {
    it("avvisa solo per gli stati con pagamento o fattura", () => {
        expect(contractLinkWarning("paid")).toContain("«Pagato»");
        expect(contractLinkWarning("invoiced")).toContain("«Fatturato»");
        expect(contractLinkWarning("open")).toBeNull();
        expect(contractLinkWarning("not_due")).toBeNull();
    });
});

describe("submitNewIntervention", () => {
    /** Il cliente si prende dai valori del dialogo, anche quando è solo testo digitato. */
    it("risolve il cliente dal dialogo e crea l'intervento con tutti i campi", async () => {
        resolveCustomerId.mockResolvedValue(30);
        createIntervention.mockResolvedValue({ id: 77 });

        const creato = await submitNewIntervention({ ...shared, customer: "Mario Rossi - 333", customerId: null });

        expect(creato).toEqual({ id: 77 });
        expect(resolveCustomerId).toHaveBeenCalledWith(null, "Mario Rossi - 333");
        expect(createIntervention).toHaveBeenCalledWith({ ...shared, customerId: 30 });
    });

    it("se il cliente non si risolve non crea niente e lascia l'errore al dialogo", async () => {
        createIntervention.mockClear();
        resolveCustomerId.mockRejectedValue(new Error("Seleziona un cliente esistente o creane uno nuovo."));

        await expect(submitNewIntervention({ ...shared, customer: "Nessuno", customerId: null })).rejects.toThrow(
            /cliente esistente/
        );
        expect(createIntervention).not.toHaveBeenCalled();
    });
});

/** L'intervento in laboratorio (ex report): dispositivo e difetto del catalogo, niente orari. */
describe("intervento in laboratorio", () => {
    const lab = {
        ...emptyInterventionFormState("2026-09-10"),
        type: "lab" as const,
        device: "Notebook",
        deviceId: "10",
        issue: "Schermo rotto",
        issueId: "21",
        charger: true,
        dataBackup: false,
    };

    it("un modulo completo non ha errori, anche senza collaboratore finché è aperto", () => {
        expect(validateInterventionForm(lab)).toEqual({});
        expect(isCollaboratorRequired(lab)).toBe(false);
    });

    it("chiuso, il collaboratore diventa obbligatorio", () => {
        const closed = { ...lab, state: "paid" as const, paymentMethod: "cash" as const, price: "50" };

        expect(isCollaboratorRequired(closed)).toBe(true);
        expect(validateInterventionForm(closed)).toEqual({ collaboratorId: "Seleziona un collaboratore" });
    });

    describe("prezzo 0 con un tecnico esterno pagato", () => {
        const paid = { ...lab, state: "paid" as const, paymentMethod: "cash" as const, collaboratorId: "40" };
        const zeroMessage = "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0";

        it("accetta prezzo 0 quando il lavoro tecnico ha un compenso", () => {
            expect(validateInterventionForm({ ...paid, technicianId: "5", technicianPrice: "40", price: "0" })).toEqual(
                {}
            );
        });

        it("vuole comunque un prezzo, anche 0", () => {
            expect(validateInterventionForm({ ...paid, technicianId: "5", technicianPrice: "40", price: "" })).toEqual({
                price: "Se il pagamento è in contanti o con carta, indica il prezzo (anche 0, se si incassa solo il lavoro tecnico)",
            });
        });

        it("senza tecnico, o con compenso vuoto o 0, il prezzo deve restare maggiore di 0", () => {
            expect(validateInterventionForm({ ...paid, price: "0" })).toEqual({ price: zeroMessage });
            expect(validateInterventionForm({ ...paid, technicianId: "5", technicianPrice: "", price: "0" })).toEqual({
                price: zeroMessage,
            });
            expect(validateInterventionForm({ ...paid, technicianId: "5", technicianPrice: "0", price: "0" })).toEqual({
                price: zeroMessage,
            });
        });

        it("vale solo per il laboratorio", () => {
            expect(
                validateInterventionForm({
                    ...paid,
                    type: "customer_site" as const,
                    technicianId: "5",
                    technicianPrice: "40",
                    price: "0",
                })
            ).toHaveProperty("price", zeroMessage);
        });
    });

    it("dà gli errori di dispositivo, difetto e delle due risposte Sì/No", () => {
        expect(
            validateInterventionForm({
                ...lab,
                device: "",
                deviceId: "",
                issue: "",
                issueId: "",
                charger: null,
                dataBackup: null,
            })
        ).toEqual({
            deviceId: "Seleziona un dispositivo",
            issueId: "Seleziona un difetto",
            charger: "Seleziona se l'alimentatore è presente",
            dataBackup: "Seleziona se deve essere effettuato il backup dati",
        });
        // Un testo digitato che non è nel catalogo non vale come scelta.
        expect(validateInterventionForm({ ...lab, deviceId: "" })).toHaveProperty("deviceId");
    });

    it("il problema scritto a mano serve solo con il difetto «Altro»", () => {
        expect(validateInterventionForm({ ...lab, issue: "Altro", issueId: "3", problem: "" })).toEqual({
            problem: 'Con il difetto "Altro" va descritto il problema',
        });
        expect(validateInterventionForm({ ...lab, issue: "Altro", issueId: "3", problem: "Non si accende" })).toEqual(
            {}
        );
    });

    it("il compenso del tecnico si chiede solo se c'è un tecnico", () => {
        expect(validateInterventionForm({ ...lab, technicianId: "", technicianPrice: "x" })).toEqual({});
        expect(validateInterventionForm({ ...lab, technicianId: "50", technicianPrice: "x" })).toHaveProperty(
            "technicianPrice"
        );
        expect(validateInterventionForm({ ...lab, technicianId: "50", technicianPrice: "25" })).toEqual({});
    });

    it("non servono gli orari, nemmeno da chiuso", () => {
        expect(
            validateInterventionForm({
                ...lab,
                state: "paid",
                paymentMethod: "cash",
                price: "5",
                collaboratorId: "40",
                startTime: "",
                endTime: "",
                description: "",
            })
        ).toEqual({});
    });

    it("il payload non manda orari, e porta dispositivo, difetto, tecnico e risposte Sì/No", () => {
        const fields = toInterventionSubmitFields({
            ...lab,
            collaboratorId: "40",
            technicianId: "50",
            technicianPrice: "25",
            alerted: true,
            password: " 0000 ",
        });

        expect(fields).toMatchObject({
            type: "lab",
            startTime: null,
            endTime: null,
            deviceId: 10,
            issueId: 21,
            password: "0000",
            charger: true,
            dataBackup: false,
            alerted: true,
            technicianId: 50,
            technicianPrice: 25,
            collaboratorId: 40,
        });
    });

    it("aperto e senza collaboratore, il collaboratore parte come null", () => {
        expect(toInterventionSubmitFields(lab).collaboratorId).toBeNull();
    });
});
