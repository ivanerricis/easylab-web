import { describe, expect, it } from "vitest";
import { daySchema, idSchema, monthSchema, priceSchema, strictIdSchema, timeSchema } from "./fieldSchemas";

describe("fieldSchemas", () => {
    it.each(["2026-02-28", "2028-02-29"])("accetta il giorno %s", (day) => {
        expect(daySchema().safeParse(day).success).toBe(true);
    });

    it.each(["2026-02-31", "2026-02-29", "2026-13-01", "0000-01-01", "2026-2-1", ""])("rifiuta il giorno %s", (day) => {
        expect(daySchema().safeParse(day).success).toBe(false);
    });

    it.each(["00:00", "23:59", "09:30:00"])("accetta l'ora %s", (time) => {
        expect(timeSchema.safeParse(time).success).toBe(true);
    });

    it.each(["24:00", "99:99", "12:60", "12:00:60", "9:30"])("rifiuta l'ora %s", (time) => {
        expect(timeSchema.safeParse(time).success).toBe(false);
    });

    it("controlla il mese", () => {
        expect(monthSchema.safeParse("2026-12").success).toBe(true);
        expect(monthSchema.safeParse("2026-13").success).toBe(false);
        expect(monthSchema.safeParse("2026-00").success).toBe(false);
    });

    it("ferma i numeri che non stanno in una colonna integer", () => {
        expect(idSchema.safeParse("2147483647").data).toBe(2_147_483_647);
        expect(idSchema.safeParse("2147483648").success).toBe(false);
        expect(strictIdSchema.safeParse("1").success).toBe(false);
    });

    it("accetta i prezzi fino a un milione di euro", () => {
        expect(priceSchema.safeParse(1_000_000).success).toBe(true);
        expect(priceSchema.safeParse(1_000_001).error?.issues[0].message).toContain("1.000.000");
        expect(priceSchema.safeParse(-1).success).toBe(false);
    });
});
