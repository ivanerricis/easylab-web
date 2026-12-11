import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

const serverLoad = vi.fn();
const serverDismiss = vi.fn();
const remindersLoad = vi.fn();

vi.mock("@/lib/notifications", () => ({
    notificationSources: [
        {
            key: "server",
            label: "Avvisi di sistema",
            load: () => serverLoad(),
            dismiss: (id: string) => serverDismiss(id),
        },
        {
            key: "interventions",
            label: "Interventi di oggi",
            emptyLabel: "Nessun intervento in programma per oggi.",
            load: () => remindersLoad(),
        },
    ],
}));

import { NotificationsMenu } from "./notifications-menu";
import { renderWithProviders } from "@/test/render";

const openMenu = async () => {
    await userEvent.click(screen.getByRole("button", { name: /^Notifiche/ }));
    return screen.getByRole("dialog");
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    serverLoad.mockResolvedValue([]);
    remindersLoad.mockResolvedValue([]);
    serverDismiss.mockResolvedValue(undefined);
});

describe("NotificationsMenu", () => {
    it("mostra il numero di voci da guardare, fino a 9+", async () => {
        remindersLoad.mockResolvedValue(
            Array.from({ length: 12 }, (_, index) => ({ id: String(index), title: `Cliente ${index}` }))
        );

        renderWithProviders(<NotificationsMenu />);

        expect(await screen.findByText("9+")).toBeInTheDocument();
    });

    /** Il pallino si vede soltanto: senza il numero nel nome, lo screen reader diceva "Notifiche" e basta. */
    it("dice nel nome del pulsante quante voci nuove ci sono, col numero vero", async () => {
        remindersLoad.mockResolvedValue(
            Array.from({ length: 12 }, (_, index) => ({ id: String(index), title: `Cliente ${index}` }))
        );

        renderWithProviders(<NotificationsMenu />);

        expect(await screen.findByRole("button", { name: "Notifiche, 12 nuove" })).toBeInTheDocument();
    });

    it("al singolare con una voce sola, e senza numero quando non c'è niente", async () => {
        remindersLoad.mockResolvedValue([{ id: "1", title: "Cliente 1" }]);

        renderWithProviders(<NotificationsMenu />);

        expect(screen.getByRole("button", { name: "Notifiche" })).toBeInTheDocument();
        expect(await screen.findByRole("button", { name: "Notifiche, 1 nuova" })).toBeInTheDocument();
    });

    it("mostra il testo della sezione vuota", async () => {
        renderWithProviders(<NotificationsMenu />);
        await waitFor(() => {
            expect(remindersLoad).toHaveBeenCalled();
        });

        await openMenu();

        expect(screen.getByText("Nessun intervento in programma per oggi.")).toBeInTheDocument();
        // La sezione degli avvisi senza voci e senza testo per il vuoto non compare.
        expect(screen.queryByText("Avvisi di sistema")).not.toBeInTheDocument();
    });

    it("apre la rotta della voce cliccata", async () => {
        serverLoad.mockResolvedValue([
            {
                id: "7",
                title: "Backup fallito",
                tone: "warning",
                description: "Share irraggiungibile",
                href: "/settings",
            },
        ]);
        renderWithProviders(<NotificationsMenu />);
        await screen.findByText("1");

        await openMenu();
        await userEvent.click(screen.getByRole("button", { name: /^Backup fallito/ }));

        expect(navigate).toHaveBeenCalledWith("/settings");
    });

    it("chiude una voce senza aprirne la rotta", async () => {
        serverLoad.mockResolvedValue([{ id: "7", title: "Backup fallito", href: "/settings" }]);
        renderWithProviders(<NotificationsMenu />);
        await screen.findByText("1");

        await openMenu();
        await userEvent.click(screen.getByRole("button", { name: "Rimuovi notifica: Backup fallito" }));

        expect(serverDismiss).toHaveBeenCalledWith("7");
        expect(navigate).not.toHaveBeenCalled();
        expect(screen.queryByText("Backup fallito")).not.toBeInTheDocument();
    });

    it("rimuove tutte le voci insieme, ognuna con la chiusura della sua sorgente", async () => {
        serverLoad.mockResolvedValue([
            { id: "7", title: "Backup fallito" },
            { id: "8", title: "SMTP non raggiungibile" },
        ]);
        remindersLoad.mockResolvedValue([{ id: "i-1", title: "Mario Rossi" }]);
        renderWithProviders(<NotificationsMenu />);
        await screen.findByText("3");

        await openMenu();
        await userEvent.click(screen.getByRole("button", { name: "Rimuovi tutte" }));

        expect(serverDismiss).toHaveBeenCalledWith("7");
        expect(serverDismiss).toHaveBeenCalledWith("8");
        expect(screen.queryByText("Backup fallito")).not.toBeInTheDocument();
        expect(screen.queryByText("Mario Rossi")).not.toBeInTheDocument();
        // Il pannello resta aperto e dice che non c'è più niente; il pulsante sparisce.
        expect(screen.getByText("Nessun intervento in programma per oggi.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Rimuovi tutte" })).not.toBeInTheDocument();
    });

    /** Dentro un menu Radix il Tab è bloccato: la X doveva essere un pulsante vero, in ordine di Tab. */
    it("raggiunge la X di ogni voce con il Tab, col titolo nel nome, e la rimuove da tastiera", async () => {
        serverLoad.mockResolvedValue([{ id: "7", title: "Backup fallito", href: "/settings" }]);
        renderWithProviders(<NotificationsMenu />);
        await screen.findByText("1");

        await openMenu();
        const remove = screen.getByRole("button", { name: "Rimuovi notifica: Backup fallito" });
        // Dalla voce (apre la rotta) il Tab arriva alla sua X: un pulsante vero, non una freccia del menu.
        screen.getByRole("button", { name: /^Backup fallito/ }).focus();
        await userEvent.tab();
        expect(remove).toHaveFocus();
        expect(remove).toHaveClass("size-9", "pointer-coarse:size-11");

        await userEvent.keyboard("{Enter}");

        expect(serverDismiss).toHaveBeenCalledWith("7");
        expect(navigate).not.toHaveBeenCalled();
    });
});
