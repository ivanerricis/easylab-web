import { describe, expect, it } from "vitest";
import { isValidPhoneNumber, PHONE_INVALID_MESSAGE, phoneNumberSchema } from "./phone";

describe("isValidPhoneNumber", () => {
    it.each([
        "333 1234567",
        "+39 333 1234567",
        "081-1234567",
        "081.123.4567",
        "  0212345678  ",
        "123456",
        "123456789012345",
        "+390811234567",
    ])("accetta %j", (value) => {
        expect(isValidPhoneNumber(value)).toBe(true);
    });

    it.each([
        ["segnaposto con poche cifre", "00000"],
        ["quattro zeri", "0000"],
        ["vuoto", ""],
        ["solo spazi", "   "],
        ["lettere", "333 abc 1234"],
        ["barra", "081/1234567"],
        ["parentesi", "(081) 1234567"],
        ["più di 15 cifre", "1234567890123456"],
        ["più di 20 caratteri", "081 123 456 789 012 3"],
        ["+ non iniziale", "333+1234567"],
        ["doppio +", "++393331234567"],
        ["cifre non ASCII", "٣٣٣١٢٣٤٥٦٧"],
    ])("rifiuta %s", (_label, value) => {
        expect(isValidPhoneNumber(value)).toBe(false);
    });
});

describe("phoneNumberSchema", () => {
    it("ripulisce gli spazi ai bordi", () => {
        expect(phoneNumberSchema.parse(" 081 1234567 ")).toBe("081 1234567");
    });

    it("risponde con il messaggio in italiano", () => {
        const result = phoneNumberSchema.safeParse("0000");

        expect(result.success).toBe(false);
        expect(result.error?.issues[0]?.message).toBe(PHONE_INVALID_MESSAGE);
    });

    it("come facoltativo accetta null e assente, ma controlla se compilato", () => {
        const optional = phoneNumberSchema.nullable().optional();

        expect(optional.parse(null)).toBeNull();
        expect(optional.parse(undefined)).toBeUndefined();
        expect(optional.safeParse("abc").success).toBe(false);
    });
});
