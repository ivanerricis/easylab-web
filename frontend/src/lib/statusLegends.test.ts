import { describe, expect, it } from "vitest";
import { contractStatusColor } from "@/lib/contracts";
import { getInterventionRowColor } from "@/lib/interventions";
import { reportStatusColor } from "@/lib/reports";
import { defaultStatusColors, isStatusKey, statusKeys } from "@/lib/statusColors";
import { contractLegend, interventionLegend, reportLegend } from "@/lib/statusLegends";
import type { InterventionStatus } from "@/types/dtos";

const legendKeys = (legend: { key: string }[]) => legend.map((item) => item.key);

describe("legende dei colori", () => {
    it("la legenda degli interventi spiega ogni significato che getInterventionRowColor può restituire", () => {
        const statuses: InterventionStatus[] = ["scheduled", "completed"];
        const booleans = [false, true];
        const returned = new Set<string>();

        for (const status of statuses) {
            for (const paid of booleans) {
                for (const toInvoice of booleans) {
                    for (const invoiced of booleans) {
                        returned.add(getInterventionRowColor({ status, paid, toInvoice, invoiced }));
                    }
                }
            }
        }

        expect(returned.size).toBe(4);
        expect([...returned].sort()).toEqual(legendKeys(interventionLegend).sort());
    });

    it("la legenda dei report spiega ogni significato di reportStatusColor", () => {
        const returned = new Set([true, false].map((closed) => reportStatusColor(closed)));

        expect([...returned].sort()).toEqual(legendKeys(reportLegend).sort());
    });

    it("la legenda dei contratti spiega ogni significato di contractStatusColor", () => {
        const returned = new Set(
            (["draft", "active", "cancelled", "expired"] as const).map((status) => contractStatusColor(status))
        );

        expect([...returned].sort()).toEqual([...new Set(legendKeys(contractLegend))].sort());
    });

    it("ogni voce ha un significato noto, distinto, e un testo", () => {
        for (const legend of [interventionLegend, reportLegend, contractLegend]) {
            expect(legend.every((item) => item.label.trim() !== "")).toBe(true);
            expect(legend.every((item) => isStatusKey(item.key))).toBe(true);
            expect(new Set(legendKeys(legend)).size).toBe(legend.length);
        }
    });

    it("ogni significato è in una legenda e ha un colore di serie", () => {
        const inLegends = new Set([
            ...legendKeys(interventionLegend),
            ...legendKeys(reportLegend),
            ...legendKeys(contractLegend),
        ]);

        expect([...inLegends].sort()).toEqual([...statusKeys].sort());
        expect(Object.keys(defaultStatusColors).sort()).toEqual([...statusKeys].sort());
    });
});
