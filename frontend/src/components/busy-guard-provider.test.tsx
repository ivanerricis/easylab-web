import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { act, useEffect } from "react";
import { expect, it, vi } from "vitest";
import type { BusyGuardState } from "@/components/busy-guard-context";
import { BusyGuardProvider } from "@/components/busy-guard-provider";
import { useBusyGuard } from "@/components/use-busy-guard";

const guard: { setBusy?: ReturnType<typeof useBusyGuard>["setBusy"] } = {};
const setBusy = (state: BusyGuardState) => guard.setBusy?.(state);

const Page = () => {
    const { setBusy: provided } = useBusyGuard();
    useEffect(() => {
        guard.setBusy = provided;
    }, [provided]);
    return <button type="button">Pagina</button>;
};

const running: BusyGuardState = {
    title: "Backup in corso",
    description: "Non chiudere",
    steps: [
        { key: "dump", label: "Copia del database" },
        { key: "pack", label: "Archivio" },
    ],
    activeStepKey: "dump",
};

it("tiene la tastiera nella finestra, annuncia fase ed esito e alla fine la restituisce alla pagina", async () => {
    const user = userEvent.setup();
    render(
        <BusyGuardProvider>
            <Page />
        </BusyGuardProvider>
    );
    const pageButton = screen.getByRole("button", { name: "Pagina" });
    pageButton.focus();

    act(() => setBusy(running));
    const overlay = screen.getByRole("alertdialog", { name: "Backup in corso" });
    const announcement = overlay.querySelector("[aria-live]")!;
    expect(overlay).toContainElement(document.activeElement as HTMLElement);
    expect(announcement).toHaveTextContent(/^Copia del database$/);
    // Il resto della pagina non esiste più per gli screen reader.
    expect(screen.queryByRole("button", { name: "Pagina" })).toBeNull();

    // Esc non arriva a quello che sta sotto, e finché si lavora non chiude niente.
    const below = vi.fn();
    document.addEventListener("keydown", below, true);
    await user.keyboard("{Escape}");
    document.removeEventListener("keydown", below, true);
    expect(below).not.toHaveBeenCalled();
    expect(overlay).toBeInTheDocument();

    await user.tab();
    expect(overlay).toContainElement(document.activeElement as HTMLElement);

    act(() =>
        setBusy({
            ...running,
            outcome: { status: "error", title: "Non riuscito", message: "Disco pieno", dismissible: true },
        })
    );
    expect(announcement).toHaveTextContent("Non riuscito. Disco pieno");
    expect(screen.getByRole("button", { name: "Chiudi" })).toHaveFocus();

    await user.keyboard("{Enter}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Pagina" })).toBeInTheDocument();
});

it("con un esito Esc chiude la finestra", async () => {
    const user = userEvent.setup();
    render(
        <BusyGuardProvider>
            <Page />
        </BusyGuardProvider>
    );
    act(() => setBusy({ ...running, outcome: { status: "error", title: "Non riuscito", dismissible: true } }));

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("alertdialog")).toBeNull();
});
