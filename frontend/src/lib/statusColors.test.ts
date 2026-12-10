import { describe, expect, it } from "vitest";
import { contractStatusColor } from "@/lib/contracts";
import { getInterventionRowColor } from "@/lib/interventions";
import { reportStatusColor } from "@/lib/reports";
import {
    defaultStatusColors,
    isStatusKey,
    resolveStatusColor,
    statusColorNames,
    statusKeys,
    statusStyles,
    toStatusColorMap,
} from "@/lib/statusColors";

describe("colori di stato", () => {
    it("le funzioni di colore restituiscono significati, e i predefiniti sono i colori di oggi", () => {
        const color = (key: string | undefined) => resolveStatusColor(defaultStatusColors, key);

        expect(color(getInterventionRowColor({ settlement: null }))).toBe("red");
        expect(color(getInterventionRowColor({ settlement: "paid" }))).toBe("blue");
        expect(color(getInterventionRowColor({ settlement: "to_invoice" }))).toBe("yellow");
        expect(color(getInterventionRowColor({ settlement: "invoiced" }))).toBe("green");
        expect(color(getInterventionRowColor({ settlement: "not_due" }))).toBe("grey");
        expect(color(getInterventionRowColor({ settlement: "contract" }))).toBe("violet");
        // I report usano gli stessi significati degli interventi (0064).
        expect(color(reportStatusColor("open"))).toBe("red");
        expect(color(reportStatusColor("paid"))).toBe("blue");
        expect(color(reportStatusColor("to_invoice"))).toBe("yellow");
        expect(color(reportStatusColor("invoiced"))).toBe("green");
        expect(color(reportStatusColor("not_due"))).toBe("grey");
        expect(color(contractStatusColor("active"))).toBe("green");
        expect(color(contractStatusColor("draft"))).toBe("yellow");
        expect(color(contractStatusColor("expired"))).toBe("red");
        expect(color(contractStatusColor("cancelled"))).toBe("red");
    });

    it("un significato prende il colore scelto, un colore semplice passa invariato", () => {
        const chosen = { ...defaultStatusColors, "intervention.toInvoice": "violet" as const };

        expect(resolveStatusColor(chosen, "intervention.toInvoice")).toBe("violet");
        expect(resolveStatusColor(chosen, "intervention.invoiced")).toBe("green");
        expect(resolveStatusColor(chosen, "red")).toBe("red");
        expect(resolveStatusColor(chosen, "fucsia")).toBeUndefined();
        expect(resolveStatusColor(chosen, undefined)).toBeUndefined();
    });

    it("completa quel che arriva dal server: chiavi mancanti e colori ignoti tornano al predefinito", () => {
        const map = toStatusColorMap({
            "intervention.unpaid": "orange",
            "intervention.invoiced": "fucsia",
            "report.open": "red",
            "altro.significato": "red",
        });

        expect(map["intervention.unpaid"]).toBe("orange");
        expect(map["intervention.invoiced"]).toBe("green");
        expect(map).not.toHaveProperty("report.open");
        expect(map).not.toHaveProperty("altro.significato");
        expect(toStatusColorMap(null)).toEqual(defaultStatusColors);
    });

    it("la tavolozza è di otto colori e ogni significato ha un colore di serie e uno stile", () => {
        expect(statusColorNames).toHaveLength(8);
        expect(Object.keys(statusStyles).sort()).toEqual([...statusColorNames].sort());
        expect(Object.keys(defaultStatusColors).sort()).toEqual([...statusKeys].sort());
        expect(statusKeys.every((key) => isStatusKey(key))).toBe(true);
        expect(isStatusKey("red")).toBe(false);
    });
});
