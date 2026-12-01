import { describe, expect, it } from "vitest";
import { contractStatusColor } from "@/lib/contracts";
import { getInterventionRowColor } from "@/lib/interventions";
import { reportStatusColor } from "@/lib/reports";
import { contractLegend, interventionLegend, reportLegend } from "@/lib/statusLegends";
import type { InterventionStatus } from "@/types/dtos";

const legendColors = (legend: { color: string }[]) => legend.map((item) => item.color);

describe("legende dei colori", () => {
    it("la legenda degli interventi spiega ogni colore che getInterventionRowColor può restituire", () => {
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
        expect([...returned].sort()).toEqual(legendColors(interventionLegend).sort());
    });

    it("la legenda dei report spiega ogni colore di reportStatusColor", () => {
        const returned = new Set([true, false].map((closed) => reportStatusColor(closed)));

        expect([...returned].sort()).toEqual(legendColors(reportLegend).sort());
    });

    it("la legenda dei contratti spiega ogni colore di contractStatusColor", () => {
        const returned = new Set(
            (["draft", "active", "cancelled", "expired"] as const).map((status) => contractStatusColor(status))
        );

        expect([...returned].sort()).toEqual([...new Set(legendColors(contractLegend))].sort());
    });

    it("ogni voce ha un colore distinto e un testo", () => {
        for (const legend of [interventionLegend, reportLegend, contractLegend]) {
            expect(legend.every((item) => item.label.trim() !== "")).toBe(true);
        }

        expect(new Set(legendColors(interventionLegend)).size).toBe(interventionLegend.length);
    });
});
