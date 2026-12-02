import { afterEach, describe, expect, it, vi } from "vitest";
import {
    formatInterventionCardStatus,
    formatInterventionStatus,
    fromLegacyInterventionValue,
    formatInterventionTime,
    formatInterventionType,
    getInterventionRowColor,
    getInterventionSettlement,
    settlementToFields,
    getInterventionValidationError,
    getTodayDateString,
    interventionDateLabel,
    interventionDescriptionLabel,
    isAssistanceInterventionType,
} from "./interventions";

type Values = Parameters<typeof getInterventionValidationError>[0];

/** Un intervento in sede completato e valido: ogni test ne rompe un campo solo. */
const validOnSite: Values = {
    type: "customer_site",
    status: "completed",
    description: "Sostituito alimentatore",
    interventionDate: "2026-09-11",
    problem: "Il PC non si accende",
    startTime: "09:00",
    endTime: "10:30",
};

const validDelivery: Values = {
    type: "material_delivery",
    status: "completed",
    description: "2 risme di carta",
    interventionDate: "2026-09-11",
    problem: "",
    startTime: "",
    endTime: "",
};

afterEach(() => {
    vi.useRealTimers();
});

describe("valori italiani dei vecchi link", () => {
    it.each([
        ["consegna_materiale", "material_delivery"],
        ["intervento_sede", "customer_site"],
        ["intervento_remoto", "remote"],
        ["programmato", "scheduled"],
        // Lo stato in lavorazione non esiste più: i vecchi link portano ai programmati.
        ["in_lavorazione", "scheduled"],
        ["in_progress", "scheduled"],
        ["completato", "completed"],
    ])("legge %s come %s", (legacy, current) => {
        expect(fromLegacyInterventionValue(legacy)).toBe(current);
    });

    it("lascia passare valori nuovi, sconosciuti e assenti", () => {
        expect(fromLegacyInterventionValue("scheduled")).toBe("scheduled");
        expect(fromLegacyInterventionValue("toString")).toBe("toString");
        expect(fromLegacyInterventionValue(null)).toBeNull();
    });
});

describe("etichette degli interventi", () => {
    it("traduce tipo e stato, lasciando passare un valore sconosciuto", () => {
        expect(formatInterventionType("remote")).toBe("Intervento da remoto");
        expect(formatInterventionStatus("scheduled")).toBe("Programmato");
        expect(formatInterventionStatus("completed")).toBe("Completato");
        expect(formatInterventionType("sconosciuto" as never)).toBe("sconosciuto");
    });

    it("distingue le consegne dagli interventi veri e propri", () => {
        expect(isAssistanceInterventionType("customer_site")).toBe(true);
        expect(isAssistanceInterventionType("remote")).toBe(true);
        expect(isAssistanceInterventionType("material_delivery")).toBe(false);

        expect(interventionDescriptionLabel("material_delivery")).toBe("Materiali da consegnare/consegnati");
        expect(interventionDescriptionLabel("customer_site")).toBe("Assistenza effettuata");
        expect(interventionDateLabel("material_delivery")).toBe("Data consegna");
        expect(interventionDateLabel("remote")).toBe("Data intervento");
    });

    it("mostra l'orario senza secondi, o un trattino se manca", () => {
        expect(formatInterventionTime("09:30:00")).toBe("09:30");
        expect(formatInterventionTime(null)).toBe("-");
    });

    it("scrive la data di oggi nel fuso locale, non in UTC", () => {
        // 00:30 del 12 settembre in Italia è ancora l'11 in UTC: toISOString sbaglierebbe.
        vi.useFakeTimers();
        vi.setSystemTime(new Date(2026, 8, 12, 0, 30));

        expect(getTodayDateString()).toBe("2026-09-12");
    });
});

describe("getInterventionValidationError", () => {
    it("accetta un intervento completo", () => {
        expect(getInterventionValidationError(validOnSite)).toBeNull();
        expect(getInterventionValidationError(validDelivery)).toBeNull();
    });

    it("chiede la descrizione con il testo adatto al tipo", () => {
        expect(getInterventionValidationError({ ...validOnSite, description: "  " })).toEqual({
            field: "description",
            message: "Indica il tipo di assistenza effettuata",
        });
        expect(getInterventionValidationError({ ...validDelivery, description: "" })).toEqual({
            field: "description",
            message: "Indica i materiali da consegnare",
        });
    });

    /**
     * Un intervento programmato descrive un lavoro non ancora svolto: pretendere l'assistenza
     * effettuata o l'orario renderebbe impossibile metterlo in agenda.
     */
    it("non chiede descrizione né orari a un intervento solo programmato", () => {
        expect(
            getInterventionValidationError({
                ...validOnSite,
                status: "scheduled",
                description: "",
                startTime: "",
                endTime: "",
            })
        ).toBeNull();
    });

    it("chiede comunque il problema anche a un intervento programmato", () => {
        expect(getInterventionValidationError({ ...validOnSite, status: "scheduled", problem: "" })).toEqual({
            field: "problem",
            message: "Indica il problema riscontrato",
        });
    });

    it("chiede la data con il testo adatto al tipo", () => {
        expect(getInterventionValidationError({ ...validOnSite, interventionDate: "" })?.message).toBe(
            "Seleziona la data dell'intervento"
        );
        expect(getInterventionValidationError({ ...validDelivery, interventionDate: "" })?.message).toBe(
            "Seleziona la data di consegna"
        );
    });

    it("non chiede problema e orari a una consegna", () => {
        expect(getInterventionValidationError({ ...validDelivery, startTime: "12:00", endTime: "08:00" })).toBeNull();
    });

    it("indica quale orario manca", () => {
        expect(getInterventionValidationError({ ...validOnSite, startTime: "" })).toEqual({
            field: "startTime",
            message: "Indica l'ora di inizio e di fine assistenza",
        });
        expect(getInterventionValidationError({ ...validOnSite, endTime: "" })?.field).toBe("endTime");
    });

    it("rifiuta un orario di fine che non segue l'inizio, anche se programmato", () => {
        const expected = { field: "endTime", message: "L'ora di fine deve essere successiva all'ora di inizio" };

        expect(getInterventionValidationError({ ...validOnSite, endTime: "09:00" })).toEqual(expected);
        expect(
            getInterventionValidationError({
                ...validOnSite,
                status: "scheduled",
                startTime: "11:00",
                endTime: "10:00",
            })
        ).toEqual(expected);
    });

    it("riporta un errore alla volta, nell'ordine dei campi", () => {
        expect(
            getInterventionValidationError({ ...validOnSite, description: "", interventionDate: "", problem: "" })
                ?.field
        ).toBe("description");
    });
});

describe("getInterventionRowColor", () => {
    const base = { status: "completed", paid: false, toInvoice: false, invoiced: false } as const;

    it("rosso: programmato, qualunque sia la chiusura", () => {
        expect(getInterventionRowColor({ ...base, status: "scheduled" })).toBe("intervention.unpaid");
        // Lo stato viene prima: pagato o da fatturare ma ancora programmato resta rosso.
        expect(getInterventionRowColor({ ...base, status: "scheduled", paid: true })).toBe("intervention.unpaid");
        expect(getInterventionRowColor({ ...base, status: "scheduled", toInvoice: true, invoiced: true })).toBe(
            "intervention.unpaid"
        );
    });

    it("rosso: completato, né pagato né da fatturare", () => {
        expect(getInterventionRowColor(base)).toBe("intervention.unpaid");
    });

    it("blu: pagato sul posto", () => {
        expect(getInterventionRowColor({ ...base, paid: true })).toBe("intervention.paidNoInvoice");
    });

    /** Il caso di produzione: chi si fattura paga dopo, e la riga restava rossa finché non era pagata. */
    it("giallo: da fatturare e non fatturato, anche se non è pagato", () => {
        expect(getInterventionRowColor({ ...base, toInvoice: true })).toBe("intervention.toInvoice");
        // Una riga di prima della 0053 pagata e da fatturare: vale la fattura.
        expect(getInterventionRowColor({ ...base, paid: true, toInvoice: true })).toBe("intervention.toInvoice");
    });

    it("verde: fatturato", () => {
        expect(getInterventionRowColor({ ...base, toInvoice: true, invoiced: true })).toBe("intervention.invoiced");
    });
});

describe("chiusura dell'intervento", () => {
    it("la fattura prevale su un pagamento di prima della 0053, e il modulo manda campi coerenti", () => {
        expect(getInterventionSettlement({ paymentMethod: "card", toInvoice: false })).toBe("card");
        expect(getInterventionSettlement({ paymentMethod: "cash", toInvoice: true })).toBe("to_invoice");
        expect(settlementToFields("to_invoice")).toEqual({ paymentMethod: "non_paid", toInvoice: true });
        expect(settlementToFields("card")).toEqual({ paymentMethod: "card", toInvoice: false });
    });
});

describe("formatInterventionCardStatus", () => {
    const base = { status: "completed", paid: false, toInvoice: false, invoiced: false } as const;

    it("dice cosa significa il colore della riga, distinguendo i due rossi", () => {
        expect(formatInterventionCardStatus({ ...base, status: "scheduled", paid: true })).toBe("Programmato");
        expect(formatInterventionCardStatus(base)).toBe("Da incassare");
        expect(formatInterventionCardStatus({ ...base, paid: true })).toBe("Pagato");
        expect(formatInterventionCardStatus({ ...base, toInvoice: true })).toBe("Da fatturare");
        expect(formatInterventionCardStatus({ ...base, toInvoice: true, invoiced: true })).toBe("Fatturato");
    });
});
