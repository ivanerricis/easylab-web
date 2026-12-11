import { describe, expect, it } from "vitest";
import {
    isAllowedPreferenceKey,
    maxPreferencesTotalBytes,
    mergePreferences,
    preferencesPatchSchema,
} from "./preferenceKeys";

describe("isAllowedPreferenceKey", () => {
    it.each([
        "vite-ui-theme",
        "easylab-web-theme-accent",
        "easylab-web-theme-accent-custom",
        "easylab-web-calendar-view",
        "easylab-web-calendar-filters",
        "easylab-web-motion",
        "easylab-web-table-rows-per-page",
        "easylab-web-table-rows-per-page:interventions",
        "easylab-web-table-column-widths:reports",
        "easylab-web-table-hidden-columns:customers",
        "easylab-web-table-column-order:interventions",
        "easylab-web-list-default-filters:interventions",
        "sidebar-group-settings",
    ])("ammette %s", (key) => {
        expect(isAllowedPreferenceKey(key)).toBe(true);
    });

    it.each([
        "",
        "notifications-dismissed",
        "list-scroll-positions",
        "__proto__",
        "easylab-web-table-column-widths:",
        "sidebar-group-",
        "easylab-web-list-default-filters:",
        "easylab-web-unknown",
        `easylab-web-table-column-widths:${"x".repeat(100)}`,
    ])("rifiuta %j", (key) => {
        expect(isAllowedPreferenceKey(key)).toBe(false);
    });
});

describe("preferencesPatchSchema", () => {
    it("accetta set e remove, anche da soli o vuoti", () => {
        expect(preferencesPatchSchema.safeParse({}).success).toBe(true);
        expect(preferencesPatchSchema.safeParse({ set: { "vite-ui-theme": "dark" } }).success).toBe(true);
        expect(preferencesPatchSchema.safeParse({ remove: ["vite-ui-theme"] }).success).toBe(true);
    });

    it("rifiuta chiavi non ammesse, campi in più e valori non stringa", () => {
        expect(preferencesPatchSchema.safeParse({ set: { altro: "x" } }).success).toBe(false);
        expect(preferencesPatchSchema.safeParse({ remove: ["altro"] }).success).toBe(false);
        expect(preferencesPatchSchema.safeParse({ nuovo: 1 }).success).toBe(false);
        expect(preferencesPatchSchema.safeParse({ set: { "vite-ui-theme": 3 } }).success).toBe(false);
    });

    it("tiene il valore entro 4 KB, contando i byte e non i caratteri", () => {
        const key = "easylab-web-table-column-order:t";

        expect(preferencesPatchSchema.safeParse({ set: { [key]: "a".repeat(4096) } }).success).toBe(true);
        expect(preferencesPatchSchema.safeParse({ set: { [key]: "a".repeat(4097) } }).success).toBe(false);
        // 2049 caratteri da 2 byte = 4098 byte.
        expect(preferencesPatchSchema.safeParse({ set: { [key]: "\u00e8".repeat(2049) } }).success).toBe(false);
    });

    it("accetta come colore principale solo #rrggbb", () => {
        const key = "easylab-web-theme-accent-custom";

        expect(preferencesPatchSchema.safeParse({ set: { [key]: "#1a2B3c" } }).success).toBe(true);
        for (const value of ["", "red", "#fff", "1a2b3c", "#1a2b3cff", "#gggggg", "url(x)"]) {
            expect(preferencesPatchSchema.safeParse({ set: { [key]: value } }).success).toBe(false);
        }
        // Togliere il colore (ripristino) resta sempre possibile.
        expect(preferencesPatchSchema.safeParse({ remove: [key] }).success).toBe(true);
    });

    it("limita il numero di voci per richiesta", () => {
        const many = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`sidebar-group-${i}`, "open"]));

        expect(preferencesPatchSchema.safeParse({ set: many }).success).toBe(false);
    });
});

describe("mergePreferences", () => {
    it("unisce senza toccare l'originale", () => {
        const current = { "vite-ui-theme": "dark", "easylab-web-font-size": "lg" };

        const merged = mergePreferences(current, { set: { "vite-ui-theme": "light" } });

        expect(merged).toEqual({ "vite-ui-theme": "light", "easylab-web-font-size": "lg" });
        expect(current["vite-ui-theme"]).toBe("dark");
    });

    it("toglie le chiavi di remove, e set vince se la stessa chiave è in entrambi", () => {
        const merged = mergePreferences(
            { "vite-ui-theme": "dark", "easylab-web-font-size": "lg" },
            { remove: ["easylab-web-font-size", "vite-ui-theme"], set: { "vite-ui-theme": "light" } }
        );

        expect(merged).toEqual({ "vite-ui-theme": "light" });
    });

    it("rimuovere una chiave assente non è un errore", () => {
        expect(mergePreferences({}, { remove: ["vite-ui-theme"] })).toEqual({});
    });

    it("restituisce null se il totale supera 64 KB", () => {
        const current: Record<string, string> = {};

        for (let i = 0; i < 16; i += 1) {
            current[`easylab-web-table-column-order:t${i}`] = "a".repeat(4000);
        }

        expect(mergePreferences(current, {})).not.toBeNull();
        expect(
            mergePreferences(current, { set: { "easylab-web-table-column-order:extra": "a".repeat(4096) } })
        ).toBeNull();
        expect(maxPreferencesTotalBytes).toBe(64 * 1024);
    });
});
