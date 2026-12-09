import { describe, expect, it } from "vitest";
import {
    analyzeAccent,
    contrastRatio,
    darkBackgroundHex,
    describeRatio,
    formatRatio,
    lightBackgroundHex,
    normalizeHex,
    pickForeground,
    relativeLuminance,
} from "./colorContrast";

describe("contrastRatio", () => {
    it("bianco su nero è 21:1, e il rapporto è simmetrico", () => {
        expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 5);
        expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    });

    it("lo stesso colore dà 1:1", () => {
        expect(contrastRatio("#2a75b9", "#2a75b9")).toBeCloseTo(1, 5);
    });

    it("#777777 su bianco è circa 4,48:1, appena sotto la soglia del testo", () => {
        expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
    });

    it("la luminanza va da 0 a 1", () => {
        expect(relativeLuminance("#000000")).toBe(0);
        expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 5);
    });
});

describe("formatRatio", () => {
    it("scrive con la virgola e arrotonda per difetto", () => {
        expect(formatRatio(21)).toBe("21,0:1");
        expect(formatRatio(5.2)).toBe("5,2:1");
        expect(formatRatio(4.49)).toBe("4,4:1");
    });
});

describe("normalizeHex", () => {
    it("accetta #rrggbb, anche senza # o in maiuscolo, e scarta il resto", () => {
        expect(normalizeHex("#2A75B9")).toBe("#2a75b9");
        expect(normalizeHex("2a75b9")).toBe("#2a75b9");
        expect(normalizeHex(" #2a75b9 ")).toBe("#2a75b9");
        expect(normalizeHex("#fff")).toBeNull();
        expect(normalizeHex("#12345")).toBeNull();
        expect(normalizeHex("blu")).toBeNull();
        expect(normalizeHex("")).toBeNull();
    });
});

describe("pickForeground", () => {
    it("bianco sui colori scuri, quasi nero sui chiari", () => {
        expect(pickForeground("#1e3a8a")).toBe("#ffffff");
        expect(pickForeground("#ffe14d")).not.toBe("#ffffff");
    });
});

describe("analyzeAccent", () => {
    it("il blu predefinito passa e in scuro resta com'è", () => {
        const analysis = analyzeAccent("#2a75b9");

        expect(analysis.ok).toBe(true);
        expect(analysis.buttonRatio).toBeGreaterThanOrEqual(4.5);
        expect(analysis.darkAdjusted).toBe(false);
        expect(analysis.suggestion).toBeNull();
    });

    it("un grigio a metà scala non regge il testo (4,48:1 con il bianco) e ne propone uno vicino che passa", () => {
        const analysis = analyzeAccent("#777777");

        expect(analysis.buttonRatio).toBeCloseTo(4.48, 2);
        expect(analysis.buttonOk).toBe(false);
        expect(analysis.ok).toBe(false);
        expect(analyzeAccent(analysis.suggestion as string).ok).toBe(true);
    });

    it("i colori saturi comuni passano", () => {
        for (const hex of ["#ff0000", "#00ff00", "#0000ff", "#b34432", "#0f766e"]) {
            expect(analyzeAccent(hex).buttonOk).toBe(true);
        }
    });

    it("un giallo chiaro non si stacca dallo sfondo chiaro: non passa e ne propone uno più scuro che passa", () => {
        const analysis = analyzeAccent("#ffee88");

        expect(analysis.lightOk).toBe(false);
        expect(analysis.ok).toBe(false);
        expect(analysis.suggestion).not.toBeNull();
        expect(analyzeAccent(analysis.suggestion as string).ok).toBe(true);
    });

    it("un colore troppo scuro per il tema scuro viene schiarito da solo fino a 3:1", () => {
        const analysis = analyzeAccent("#1a1a40");

        expect(analysis.darkRatio).toBeLessThan(3);
        expect(analysis.darkAdjusted).toBe(true);
        expect(analysis.darkHex).not.toBe("#1a1a40");
        expect(contrastRatio(analysis.darkHex, darkBackgroundHex)).toBeGreaterThanOrEqual(3);
        expect(analysis.darkButtonRatio).toBeGreaterThanOrEqual(4.5);
        // Il chiaro non cambia e passa: la variante riguarda solo il tema scuro.
        expect(analysis.ok).toBe(true);
    });

    it("gli sfondi di riferimento sono chiaro e scuro", () => {
        expect(relativeLuminance(lightBackgroundHex)).toBeGreaterThan(0.8);
        expect(relativeLuminance(darkBackgroundHex)).toBeLessThan(0.01);
    });
});

describe("describeRatio", () => {
    it("distingue insufficiente, sufficiente e buono", () => {
        expect(describeRatio(2.9, 3)).toBe("insufficiente");
        expect(describeRatio(3.5, 3)).toBe("sufficiente");
        expect(describeRatio(7, 4.5)).toBe("buono");
    });
});
