import { describe, expect, it } from "vitest";
import { shiftDayByMonths, visibleDays } from "./phoneCalendarDays";

describe("visibleDays", () => {
    it("la settimana va da lunedì a domenica, anche a cavallo dell'anno", () => {
        const week = visibleDays("2027-01-01", false);
        expect(week).toHaveLength(7);
        expect([week[0], week[6]]).toEqual(["2026-12-28", "2027-01-03"]);
        // La domenica chiude la sua settimana, non apre la successiva.
        expect(visibleDays("2026-12-27", false)[0]).toBe("2026-12-21");
    });

    it("il mese è fatto di settimane intere che coprono dal primo all'ultimo giorno", () => {
        const december = visibleDays("2026-12-26", true);
        expect([december[0], december.at(-1), december.length]).toEqual(["2026-11-30", "2027-01-03", 35]);
        // Febbraio 2027 comincia di lunedì e ha 28 giorni: quattro settimane esatte.
        expect(visibleDays("2027-02-10", true)).toHaveLength(28);
        // I giorni del cambio dell'ora (28 marzo e 25 ottobre) ci sono una volta sola.
        for (const day of ["2027-03-28", "2026-10-25"]) {
            expect(visibleDays(day, true).filter((value) => value === day)).toHaveLength(1);
        }
    });
});

describe("shiftDayByMonths", () => {
    it("tiene il giorno, o l'ultimo del mese se non c'è", () => {
        expect(shiftDayByMonths("2026-12-26", 1)).toBe("2027-01-26");
        expect(shiftDayByMonths("2027-01-31", 1)).toBe("2027-02-28");
        expect(shiftDayByMonths("2027-01-15", -1)).toBe("2026-12-15");
    });
});
