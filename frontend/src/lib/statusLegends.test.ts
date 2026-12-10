import { describe, expect, it } from "vitest";
import { contractStatusColor } from "@/lib/contracts";
import { getInterventionRowColor } from "@/lib/interventions";
import { defaultStatusColors, isStatusKey, statusKeys } from "@/lib/statusColors";
import { contractLegend, interventionLegend } from "@/lib/statusLegends";
import { allInterventionStates } from "@/lib/interventionStates";

const legendKeys = (legend: { key: string }[]) => legend.map((item) => item.key);

describe("legende dei colori", () => {
    it("la legenda degli interventi spiega ogni significato che getInterventionRowColor può restituire", () => {
        const returned = new Set(
            allInterventionStates.map((state) =>
                getInterventionRowColor({ settlement: state === "open" ? null : state })
            )
        );

        expect(returned.size).toBe(6);
        expect([...returned].sort()).toEqual(legendKeys(interventionLegend).sort());
    });

    it("la legenda dei contratti spiega ogni significato di contractStatusColor", () => {
        const returned = new Set(
            (["draft", "active", "cancelled", "expired"] as const).map((status) => contractStatusColor(status))
        );

        expect([...returned].sort()).toEqual([...new Set(legendKeys(contractLegend))].sort());
    });

    it("ogni voce ha un significato noto, distinto, e un testo", () => {
        for (const legend of [interventionLegend, contractLegend]) {
            expect(legend.every((item) => item.label.trim() !== "")).toBe(true);
            expect(legend.every((item) => isStatusKey(item.key))).toBe(true);
            expect(new Set(legendKeys(legend)).size).toBe(legend.length);
        }
    });

    it("ogni significato è in una legenda e ha un colore di serie", () => {
        const inLegends = new Set([...legendKeys(interventionLegend), ...legendKeys(contractLegend)]);

        expect([...inLegends].sort()).toEqual([...statusKeys].sort());
        expect(Object.keys(defaultStatusColors).sort()).toEqual([...statusKeys].sort());
    });
});
