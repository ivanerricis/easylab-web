import { describe, expect, it } from "vitest";
import { isValidPhoneNumber, PHONE_INVALID_MESSAGE, phoneNumberError } from "./phone";

describe("isValidPhoneNumber", () => {
    it.each([
        "333 1234567",
        "+39 333 1234567",
        "081-1234567",
        "081.123.4567",
        "  0212345678  ",
        "123456",
        "123456789012345",
    ])("accetta %j", (value) => {
        expect(isValidPhoneNumber(value)).toBe(true);
    });

    it.each([
        ["segnaposto con poche cifre", "00000"],
        ["quattro zeri", "0000"],
        ["vuoto", ""],
        ["lettere", "333 abc 1234"],
        ["barra", "081/1234567"],
        ["parentesi", "(081) 1234567"],
        ["più di 15 cifre", "1234567890123456"],
        ["più di 20 caratteri", "081 123 456 789 012 3"],
        ["+ non iniziale", "333+1234567"],
    ])("rifiuta %s", (_label, value) => {
        expect(isValidPhoneNumber(value)).toBe(false);
    });
});

describe("phoneNumberError", () => {
    it("accetta il vuoto (il campo obbligatorio lo controlla chi chiama) e un numero valido", () => {
        expect(phoneNumberError("")).toBeUndefined();
        expect(phoneNumberError("   ")).toBeUndefined();
        expect(phoneNumberError("+39 333 1234567")).toBeUndefined();
    });

    it("restituisce il messaggio per un numero compilato ma non valido", () => {
        expect(phoneNumberError("0000")).toBe(PHONE_INVALID_MESSAGE);
        expect(phoneNumberError("081/123456")).toBe(PHONE_INVALID_MESSAGE);
    });
});
