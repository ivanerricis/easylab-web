import { describe, expect, it } from "vitest";
import { addYears, buildContractInvoiceContent, latestInvoiceYear } from "./contractInvoiceReminder";

describe("addYears", () => {
    it("conta gli anni dall'inizio", () => {
        expect(addYears("2027-03-10", 2)).toBe("2029-03-10");
    });

    it("per chi inizia il 29 febbraio usa il 28 negli anni non bisestili e il 29 nei bisestili", () => {
        expect(addYears("2024-02-29", 1)).toBe("2025-02-28");
        expect(addYears("2024-02-29", 3)).toBe("2027-02-28");
        expect(addYears("2024-02-29", 4)).toBe("2028-02-29");
    });
});

describe("latestInvoiceYear", () => {
    const start = "2027-01-01";
    const end = "2028-01-01";

    it("prima del quindicesimo giorno non c'è nulla", () => {
        expect(latestInvoiceYear(start, end, "2027-01-15")).toBeNull();
    });

    it("al quindicesimo giorno c'è il primo anno, fino al giorno prima della fine", () => {
        expect(latestInvoiceYear(start, end, "2027-01-16")).toEqual({
            periodStart: "2027-01-01",
            periodEnd: "2027-12-31",
            isRenewal: false,
        });
    });

    it("considera solo l'ultimo anniversario scaduto, non quelli più vecchi", () => {
        expect(latestInvoiceYear(start, null, "2030-03-01")).toEqual({
            periodStart: "2030-01-01",
            periodEnd: "2030-12-31",
            isRenewal: true,
        });
        // Fra l'anniversario e il quindicesimo giorno vale ancora l'anno prima.
        expect(latestInvoiceYear(start, null, "2030-01-10")?.periodStart).toBe("2029-01-01");
    });

    it("l'anniversario alla data di fine o dopo non conta; l'ultimo periodo finisce con il contratto", () => {
        expect(latestInvoiceYear(start, "2028-01-01", "2028-02-01")?.periodStart).toBe("2027-01-01");
        expect(latestInvoiceYear(start, "2028-06-01", "2028-02-01")).toEqual({
            periodStart: "2028-01-01",
            periodEnd: "2028-05-31",
            isRenewal: true,
        });
    });

    it("inizio il 29 febbraio: anniversario il 28 febbraio negli anni non bisestili", () => {
        expect(latestInvoiceYear("2024-02-29", null, "2025-03-15")).toEqual({
            periodStart: "2025-02-28",
            periodEnd: "2026-02-27",
            isRenewal: true,
        });
        // 2028 è bisestile: l'anniversario torna il 29 e il periodo prima finisce il 28.
        expect(latestInvoiceYear("2024-02-29", null, "2028-03-20")?.periodStart).toBe("2028-02-29");
    });
});

describe("buildContractInvoiceContent", () => {
    const base = {
        contractId: 7,
        labName: "EasyLab",
        customerName: "Mario Rossi",
        packageName: "Ready 20",
        periodStart: "2027-01-01",
        periodEnd: "2027-12-31",
    };

    it("per il primo anno dice che il contratto è iniziato", () => {
        const content = buildContractInvoiceContent({ ...base, isRenewal: false });

        expect(content.subject).toBe("Fattura contratto di assistenza - Mario Rossi");
        expect(content.text).toContain(
            "il contratto di assistenza n. 7 (pacchetto Ready 20) di Mario Rossi è iniziato il 1 gennaio 2027 e va fatturato."
        );
        expect(content.text).toContain("dal 1 gennaio 2027 al 31 dicembre 2027");
        expect(content.text).toContain("Cordiali saluti,\nEasyLab");
        expect(content.title).toBe("Fattura contratto di assistenza: Mario Rossi");
    });

    it("per i rinnovi dice che si è rinnovato e senza pacchetto lo omette", () => {
        const content = buildContractInvoiceContent({
            ...base,
            packageName: null,
            periodStart: "2028-01-01",
            periodEnd: "2028-12-31",
            isRenewal: true,
        });

        expect(content.text).toContain(
            "il contratto di assistenza n. 7 di Mario Rossi si è rinnovato il 1 gennaio 2028 e va fatturato."
        );
        expect(content.message).toBe("Contratto n. 7: da fatturare il periodo dal 1 gennaio 2028 al 31 dicembre 2028.");
    });
});
