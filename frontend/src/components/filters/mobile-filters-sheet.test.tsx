import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import MobileFiltersSheet from "./mobile-filters-sheet";

const renderSheet = (activeCount: number, props: { onReset?: () => void; canReset?: boolean } = {}) =>
    render(
        <TooltipProvider>
            <MobileFiltersSheet activeCount={activeCount} {...props}>
                <div />
            </MobileFiltersSheet>
        </TooltipProvider>
    );

describe("MobileFiltersSheet", () => {
    /** Il pallino si vede soltanto: il numero deve stare nel nome del pulsante, al singolare quando è uno. */
    it.each([
        [0, "Filtri"],
        [1, "Filtri, 1 attivo"],
        [2, "Filtri, 2 attivi"],
    ])('con %i filtri attivi il pulsante si chiama "%s"', (activeCount, name) => {
        renderSheet(activeCount);

        expect(screen.getByRole("button", { name })).toBeInTheDocument();
    });

    it("il pallino mostra il numero, ma lo screen reader lo sente dal nome del pulsante", () => {
        renderSheet(2);
        expect(screen.getByText("2")).toHaveAttribute("aria-hidden", "true");
    });

    describe("Azzera", () => {
        const open = () => userEvent.click(screen.getByRole("button", { name: /^Filtri/ }));

        it("non c'è se la lista non dà un modo di azzerare", async () => {
            renderSheet(2);
            await open();

            expect(screen.queryByRole("button", { name: "Azzera" })).not.toBeInTheDocument();
        });

        it("azzera senza chiudere il pannello", async () => {
            const onReset = vi.fn();
            renderSheet(2, { onReset });
            await open();

            await userEvent.click(await screen.findByRole("button", { name: "Azzera" }));

            expect(onReset).toHaveBeenCalledTimes(1);
            expect(screen.getByRole("button", { name: "Mostra risultati" })).toBeInTheDocument();
        });

        it("è spento quando non c'è niente da azzerare", async () => {
            renderSheet(0, { onReset: vi.fn() });
            await open();

            expect(await screen.findByRole("button", { name: "Azzera" })).toBeDisabled();
        });

        it("si accende anche senza filtri se la lista lo dice (ordinamento cambiato)", async () => {
            renderSheet(0, { onReset: vi.fn(), canReset: true });
            await open();

            expect(await screen.findByRole("button", { name: "Azzera" })).toBeEnabled();
        });
    });
});
