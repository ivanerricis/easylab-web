import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

function renderTooltip(onFocus?: () => void) {
    render(
        <TooltipProvider delayDuration={0}>
            <Tooltip>
                <TooltipTrigger onFocus={onFocus}>Pulsante</TooltipTrigger>
                <TooltipContent>Suggerimento</TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
    return screen.getByRole("button", { name: "Pulsante" });
}

describe("TooltipTrigger: il focus apre il tooltip solo da tastiera", () => {
    // Il dialogo, chiudendosi, restituisce il focus al pulsante che l'aveva aperto: quel focus non è
    // `:focus-visible` e il tooltip non deve restare a schermo.
    it("non si apre a un focus che non è da tastiera, e chiama comunque l'onFocus del chiamante", () => {
        const onFocus = vi.fn();
        const trigger = renderTooltip(onFocus);
        vi.spyOn(trigger, "matches").mockImplementation((selector) => selector !== ":focus-visible");

        trigger.focus();

        expect(onFocus).toHaveBeenCalled();
        expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("si apre a un focus da tastiera", async () => {
        const trigger = renderTooltip();
        vi.spyOn(trigger, "matches").mockImplementation((selector) => selector === ":focus-visible");

        trigger.focus();

        expect(await screen.findByRole("tooltip")).toHaveTextContent("Suggerimento");
    });
});
