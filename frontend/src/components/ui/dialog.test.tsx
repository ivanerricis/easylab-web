import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";

describe("DialogContent: pulsante di chiusura", () => {
    it("si chiama 'Chiudi' una volta sola, senza un tooltip che lo ripeta", () => {
        render(
            <Dialog open>
                <DialogContent>
                    <DialogTitle>Titolo</DialogTitle>
                    <DialogDescription>Descrizione</DialogDescription>
                </DialogContent>
            </Dialog>
        );

        expect(screen.getAllByRole("button", { name: "Chiudi" })).toHaveLength(1);
        expect(screen.getAllByText("Chiudi")).toHaveLength(1);
    });
});

describe("DialogContent: focus alla chiusura", () => {
    // Il dialogo aperto da una voce del menu ⋯: all'apertura il focus è sulla voce, che poi sparisce
    // con il menu. Alla chiusura il focus deve tornare al pulsante che aveva aperto il menu.
    const Page = ({ menuOpen, dialogOpen }: { menuOpen: boolean; dialogOpen: boolean }) => (
        <>
            <button id="row-menu-trigger">Azioni riga</button>
            {menuOpen ? (
                <div role="menu" aria-labelledby="row-menu-trigger">
                    <button role="menuitem">Elimina</button>
                </div>
            ) : null}
            <Dialog open={dialogOpen}>
                <DialogContent>
                    <DialogTitle>Conferma</DialogTitle>
                    <DialogDescription>Descrizione</DialogDescription>
                </DialogContent>
            </Dialog>
        </>
    );

    it("torna al pulsante del menu se il dialogo l'ha aperto una voce di menu", async () => {
        const { rerender } = render(<Page menuOpen dialogOpen={false} />);
        screen.getByRole("menuitem", { name: "Elimina" }).focus();

        rerender(<Page menuOpen dialogOpen />);
        rerender(<Page menuOpen={false} dialogOpen />);
        rerender(<Page menuOpen={false} dialogOpen={false} />);

        // Radix sposta il focus di chiusura in un `setTimeout`.
        await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Azioni riga" })));
    });
});
