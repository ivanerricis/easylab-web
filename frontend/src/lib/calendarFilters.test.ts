import { beforeEach, describe, expect, it } from "vitest";
import {
    calendarFiltersStorageKey,
    emptyCalendarFilters,
    getStoredCalendarFilters,
    parseCalendarFilters,
    setStoredCalendarFilters,
} from "./calendarFilters";

beforeEach(() => {
    localStorage.clear();
});

describe("calendarFilters", () => {
    it("senza valore salvato mostra tutto", () => {
        expect(getStoredCalendarFilters()).toEqual(emptyCalendarFilters);
    });

    it("ricorda stati nascosti, tipo e «Solo i miei»", () => {
        setStoredCalendarFilters({ hidden: ["intervention.unpaid"], type: "lab", mine: true });

        expect(JSON.parse(localStorage.getItem(calendarFiltersStorageKey) ?? "")).toEqual({
            hidden: ["intervention.unpaid"],
            type: "lab",
            mine: true,
        });
        expect(getStoredCalendarFilters()).toEqual({ hidden: ["intervention.unpaid"], type: "lab", mine: true });
    });

    it("con tutto di serie toglie la chiave", () => {
        setStoredCalendarFilters({ hidden: [], type: "remote", mine: false });
        setStoredCalendarFilters(emptyCalendarFilters);

        expect(localStorage.getItem(calendarFiltersStorageKey)).toBeNull();
    });

    it.each([["{rotto"], ["null"], ["[]"], ['"testo"'], ["42"]])("ignora il JSON non valido %s", (raw) => {
        expect(parseCalendarFilters(raw)).toEqual(emptyCalendarFilters);
    });

    it("scarta chiavi, tipi e valori sconosciuti", () => {
        expect(
            parseCalendarFilters(
                JSON.stringify({
                    hidden: ["intervention.invoiced", "intervention.inventato", 3],
                    type: "spaziale",
                    mine: "sì",
                    altro: 1,
                })
            )
        ).toEqual({ hidden: ["intervention.invoiced"], type: "all", mine: false });
        expect(parseCalendarFilters(JSON.stringify({ hidden: "intervention.unpaid" }))).toEqual(emptyCalendarFilters);
    });
});
