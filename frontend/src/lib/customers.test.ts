import { describe, expect, it } from "vitest";
import { formatCustomerName, formatCustomerOption, resolveSelectedCustomer, toCustomerPayload } from "./customers";
import type { CustomerDto } from "@/types/dtos";

const buildCustomer = (overrides: Partial<CustomerDto> & Pick<CustomerDto, "id" | "firstName">): CustomerDto => ({
    kind: "private",
    companyName: null,
    lastName: null,
    phoneNumber: null,
    phoneNumberSecondary: null,
    email: null,
    city: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: null,
    ...overrides,
});

const option = (
    firstName: string,
    lastName: string | null,
    phoneNumber: string | null,
    phoneNumberSecondary: string | null
) => formatCustomerOption(buildCustomer({ id: 1, firstName, lastName, phoneNumber, phoneNumberSecondary }));

describe("formatCustomerName", () => {
    it("scrive un privato come nome e cognome", () => {
        expect(formatCustomerName(buildCustomer({ id: 1, firstName: "Mario", lastName: "Rossi" }))).toBe("Mario Rossi");
    });

    it("scrive un'azienda come nome azienda e referente fra parentesi", () => {
        expect(
            formatCustomerName(
                buildCustomer({
                    id: 1,
                    kind: "company",
                    companyName: "Rossi Srl",
                    firstName: "Mario",
                    lastName: "Bianchi",
                })
            )
        ).toBe("Rossi Srl (Mario Bianchi)");
    });

    it("di un'azienda senza referente scrive solo il nome azienda", () => {
        expect(
            formatCustomerName(buildCustomer({ id: 1, kind: "company", companyName: "Rossi Srl", firstName: "" }))
        ).toBe("Rossi Srl");
    });

    it("senza nome del referente resta la sola ragione sociale, o con il solo cognome tra parentesi", () => {
        const company = { id: 1, kind: "company" as const, companyName: "Rossi Srl", firstName: null };

        expect(formatCustomerName(buildCustomer(company))).toBe("Rossi Srl");
        expect(formatCustomerName(buildCustomer({ ...company, lastName: "Bianchi" }))).toBe("Rossi Srl (Bianchi)");
    });

    it("ignora un nome azienda rimasto su un privato", () => {
        expect(
            formatCustomerName(buildCustomer({ id: 1, kind: "private", companyName: "Rossi Srl", firstName: "Mario" }))
        ).toBe("Mario");
    });
});

describe("toCustomerPayload", () => {
    const values = {
        kind: "company" as const,
        companyName: "  Rossi Srl ",
        firstName: " Mario ",
        lastName: "",
        phoneNumber: "333",
        phoneNumberSecondary: "",
        email: "",
        city: "",
    };

    it("manda il nome azienda ripulito per un'azienda", () => {
        expect(toCustomerPayload(values)).toEqual(
            expect.objectContaining({ kind: "company", companyName: "Rossi Srl", firstName: "Mario", lastName: null })
        );
    });

    it("manda null come nome del referente quando è vuoto", () => {
        expect(toCustomerPayload({ ...values, firstName: "  " })).toEqual(expect.objectContaining({ firstName: null }));
    });

    it("passando a privato azzera il nome azienda", () => {
        expect(toCustomerPayload({ ...values, kind: "private" })).toEqual(
            expect.objectContaining({ kind: "private", companyName: null })
        );
    });
});

describe("formatCustomerOption", () => {
    it("scrive nome, cognome e telefono principale", () => {
        expect(option("Mario", "Rossi", "333 1234567", "06 123456")).toBe("Mario Rossi - 333 1234567");
    });

    it("ricade sul telefono secondario e poi su N/D", () => {
        expect(option("Mario", "Rossi", null, "06 123456")).toBe("Mario Rossi - 06 123456");
        expect(option("Mario", "Rossi", "  ", "  ")).toBe("Mario Rossi - N/D");
        expect(option("Mario", "Rossi", null, null)).toBe("Mario Rossi - N/D");
    });

    it("non lascia spazi in coda quando manca il cognome", () => {
        expect(option("Mario", null, "333", null)).toBe("Mario - 333");
    });

    it("per un'azienda scrive il nome azienda, il referente e il telefono", () => {
        expect(
            formatCustomerOption(
                buildCustomer({
                    id: 1,
                    kind: "company",
                    companyName: "Rossi Srl",
                    firstName: "Mario",
                    lastName: "Bianchi",
                    phoneNumber: "333",
                })
            )
        ).toBe("Rossi Srl (Mario Bianchi) - 333");
    });
});

describe("resolveSelectedCustomer", () => {
    const mario = buildCustomer({ id: 1, firstName: "Mario", lastName: "Rossi", phoneNumber: "333" });
    const anna = buildCustomer({ id: 2, firstName: "Anna", lastName: "D'Angelo", phoneNumber: "347" });

    it("trova un'azienda dalla stringa dell'opzione e dal solo nome", () => {
        const rossiSrl = buildCustomer({
            id: 9,
            kind: "company",
            companyName: "Rossi Srl",
            firstName: "Mario",
            lastName: "Bianchi",
            phoneNumber: "333",
        });

        expect(resolveSelectedCustomer([mario, rossiSrl], "Rossi Srl (Mario Bianchi) - 333")).toBe(rossiSrl);
        expect(resolveSelectedCustomer([mario, rossiSrl], "rossi srl (mario bianchi)")).toBe(rossiSrl);
    });

    it("trova il cliente dalla stringa esatta dell'opzione", () => {
        expect(resolveSelectedCustomer([mario, anna], "Mario Rossi - 333")).toBe(mario);
    });

    /**
     * È il motivo della normalizzazione: chi digita non rispetta maiuscole, accenti e spazi
     * doppi, ma sta indicando lo stesso cliente.
     */
    it("ignora maiuscole, accenti e spazi doppi", () => {
        const nicola = buildCustomer({ id: 3, firstName: "Nicolò", lastName: "Esposito", phoneNumber: "320" });

        expect(resolveSelectedCustomer([mario, anna, nicola], "  ANNA   d'angelo - 347 ")).toBe(anna);
        expect(resolveSelectedCustomer([mario, anna, nicola], "nicolo esposito - 320")).toBe(nicola);
    });

    it("accetta il solo nome quando identifica un cliente solo", () => {
        expect(resolveSelectedCustomer([mario, anna], "Mario Rossi")).toBe(mario);
    });

    it("restituisce null quando nessun cliente corrisponde", () => {
        expect(resolveSelectedCustomer([mario, anna], "Luigi Verdi")).toBeNull();
        expect(resolveSelectedCustomer([], "Mario Rossi")).toBeNull();
    });

    it("rifiuta un nome condiviso da più clienti senza telefono", () => {
        const otherMario = buildCustomer({ id: 4, firstName: "Mario", lastName: "Rossi", phoneNumber: "339" });

        expect(() => resolveSelectedCustomer([mario, otherMario], "Mario Rossi")).toThrow(
            "Esistono più clienti con lo stesso nome"
        );
        // Con il telefono l'omonimia si risolve.
        expect(resolveSelectedCustomer([mario, otherMario], "Mario Rossi - 339")).toBe(otherMario);
    });

    it("rifiuta una stringa completa che corrisponde a più clienti", () => {
        const twin = buildCustomer({ id: 5, firstName: "Mario", lastName: "Rossi", phoneNumber: "333" });

        expect(() => resolveSelectedCustomer([mario, twin], "Mario Rossi - 333")).toThrow(
            "Il cliente selezionato non è univoco"
        );
    });
});
