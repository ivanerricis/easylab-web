import { describe, expect, it } from "vitest";
import { mergeIntervention, newInterventionRow, toInterventionUpdate } from "./interventionMerge";

type Existing = Parameters<typeof mergeIntervention>[0];

const labValues = {
    deviceId: 4,
    issueId: 5,
    password: "1234",
    dataBackup: true,
    charger: true,
    alerted: true,
    pickedUp: true,
    technicianId: 6,
    technicianPrice: 2000,
};

const emptyLab = {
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

const existing = (values: Partial<Existing>) =>
    ({
        type: "customer_site",
        customerId: 1,
        description: "Fatto",
        problem: "Non stampa",
        note: "Nota",
        price: 5000,
        paymentMethod: "cash",
        settlement: "paid",
        invoiceNumber: null,
        invoiceDate: null,
        collaboratorId: 2,
        contractId: null,
        customerDeviceId: 3,
        interventionDate: "2026-12-01",
        startTime: "09:00",
        endTime: "10:00",
        ...emptyLab,
        ...values,
    }) as Existing;

describe("newInterventionRow", () => {
    it("tiene i campi del laboratorio solo su un laboratorio", () => {
        expect(newInterventionRow({ type: "lab", customerId: 1, ...labValues })).toMatchObject(labValues);
        expect(newInterventionRow({ type: "customer_site", customerId: 1, ...labValues })).toMatchObject(emptyLab);
    });

    it("scrive NULL per i testi vuoti", () => {
        const row = newInterventionRow({
            type: "customer_site",
            customerId: 1,
            description: "",
            problem: "",
            note: "",
        });

        expect(row).toMatchObject({ description: null, problem: null, note: null });
    });
});

describe("mergeIntervention", () => {
    it("lascia com'è ciò che non è nel corpo e svuota ciò che arriva null", () => {
        const row = mergeIntervention(existing({}), { note: null, collaboratorId: null });

        expect(row).toMatchObject({
            note: null,
            collaboratorId: null,
            description: "Fatto",
            problem: "Non stampa",
            price: 5000,
            customerDeviceId: 3,
            startTime: "09:00",
        });
    });

    it("azzera i campi del laboratorio quando il tipo cambia", () => {
        const lab = existing({ type: "lab", startTime: null, endTime: null, ...labValues });

        expect(mergeIntervention(lab, { note: "x" })).toMatchObject(labValues);
        expect(mergeIntervention(lab, { type: "customer_site" })).toMatchObject(emptyLab);
    });

    it("passando a laboratorio toglie gli orari di prima, ma tiene quelli nel corpo per farli rifiutare", () => {
        expect(mergeIntervention(existing({}), { type: "lab" })).toMatchObject({ startTime: null, endTime: null });
        expect(mergeIntervention(existing({}), { type: "lab", startTime: "11:00" }).startTime).toBe("11:00");
    });
});

describe("toInterventionUpdate", () => {
    it("non scrive cliente e contratto, e toglie gli orari a un laboratorio, che tiene il problema", () => {
        const update = toInterventionUpdate(mergeIntervention(existing({}), { type: "lab", startTime: "11:00" }));

        expect(update).not.toHaveProperty("type");
        expect(update).not.toHaveProperty("customerId");
        expect(update).not.toHaveProperty("contractId");
        expect(update).toMatchObject({ problem: "Non stampa", startTime: null, endTime: null });
    });

    it("tiene problema e orari di un intervento dal cliente", () => {
        expect(toInterventionUpdate(mergeIntervention(existing({}), {}))).toMatchObject({
            problem: "Non stampa",
            startTime: "09:00",
            endTime: "10:00",
        });
    });
});
