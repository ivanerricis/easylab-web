import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import StatusLegend from "@/components/status-legend";
import { StatusColorsContext } from "@/components/status-colors-context";
import { defaultStatusColors, type StatusColorMap } from "@/lib/statusColors";
import { interventionLegend } from "@/lib/statusLegends";

const renderLegend = (colors?: StatusColorMap) =>
    render(
        colors ? (
            <StatusColorsContext.Provider value={{ colors, setColors: () => {} }}>
                <StatusLegend items={interventionLegend} />
            </StatusColorsContext.Provider>
        ) : (
            <StatusLegend items={interventionLegend} />
        )
    );

const dotClass = (label: string) =>
    within(screen.getByRole("list", { name: "Legenda dei colori" }))
        .getByText(label)
        .querySelector("span")?.className ?? "";

describe("StatusLegend", () => {
    it("senza una scelta mostra i colori di oggi", () => {
        renderLegend();

        expect(dotClass("Programmato o da incassare")).toContain("bg-status-red");
        expect(dotClass("Pagato, senza fattura")).toContain("bg-status-blue");
        expect(dotClass("Da fatturare")).toContain("bg-status-yellow");
        expect(dotClass("Pagato e fatturato")).toContain("bg-status-green");
    });

    it("segue i colori scelti dall'amministratore", () => {
        renderLegend({ ...defaultStatusColors, "intervention.toInvoice": "violet", "intervention.unpaid": "orange" });

        expect(dotClass("Da fatturare")).toContain("bg-status-violet");
        expect(dotClass("Programmato o da incassare")).toContain("bg-status-orange");
        expect(dotClass("Pagato e fatturato")).toContain("bg-status-green");
    });
});
