import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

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

describe("DialogContent: modale senza toccare il body", () => {
    // La modalità modale di Radix metteva `pointer-events: none` e il blocco dello scorrimento sul
    // body, e ogni apertura ricalcolava lo stile di tutta la pagina (vedi `Dialog`). Il dialogo
    // resta modale lo stesso: overlay, resto della pagina nascosto agli screen reader, focus chiuso
    // dentro.
    const Page = ({ open }: { open: boolean }) => (
        <>
            <main>
                <button>Fuori</button>
            </main>
            <Dialog open={open}>
                <DialogContent>
                    <DialogTitle>Titolo</DialogTitle>
                    <DialogDescription>Descrizione</DialogDescription>
                    <input aria-label="Nome" />
                </DialogContent>
            </Dialog>
        </>
    );

    it("non tocca lo stile del body, ma copre e nasconde la pagina", () => {
        render(<Page open />);

        expect(document.body.style.pointerEvents).toBe("");
        expect(document.body).not.toHaveAttribute("data-scroll-locked");
        expect(document.querySelector('[data-slot="dialog-overlay"]')).toHaveAttribute("data-state", "open");
        expect(screen.getByRole("dialog")).toHaveAttribute("aria-modal", "true");
        expect(document.querySelector("main")?.closest('[aria-hidden="true"]')).not.toBeNull();
    });

    it("toglie aria-hidden dalla pagina quando si chiude", async () => {
        const { rerender } = render(<Page open />);
        rerender(<Page open={false} />);

        await waitFor(() =>
            expect(document.querySelector("[aria-hidden='true'] main, main[aria-hidden='true']")).toBeNull()
        );
    });

    it("tiene il focus dentro il dialogo con Tab", async () => {
        const user = userEvent.setup();
        render(<Page open />);

        await waitFor(() => expect(screen.getByRole("textbox", { name: "Nome" })).toHaveFocus());

        for (let i = 0; i < 4; i++) {
            await user.tab();
            expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
        }

        await user.tab({ shift: true });
        expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
    });

    it("si apre e si chiude anche senza `open` (con il suo pulsante)", async () => {
        const user = userEvent.setup();
        render(
            <Dialog>
                <DialogTrigger>Apri</DialogTrigger>
                <DialogContent>
                    <DialogTitle>Titolo</DialogTitle>
                    <DialogDescription>Descrizione</DialogDescription>
                </DialogContent>
            </Dialog>
        );

        await user.click(screen.getByRole("button", { name: "Apri" }));
        expect(screen.getByRole("dialog")).toBeInTheDocument();
        expect(document.querySelector('[data-slot="dialog-overlay"]')).toHaveAttribute("data-state", "open");

        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });
});
