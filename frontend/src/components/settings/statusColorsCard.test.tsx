import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const updateStatusColorSettings = vi.hoisted(() => vi.fn());

vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/api/settings", () => ({ updateStatusColorSettings }));

import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import { StatusColorsContext } from "@/components/status-colors-context";
import { defaultStatusColors, type StatusColorMap } from "@/lib/statusColors";
import type { UserDto } from "@/lib/api";
import StatusColorsCard from "./statusColorsCard";

const admin: UserDto = {
    id: 1,
    username: "admin",
    createdAt: "2026-01-01T00:00:00.000Z",
    mustChangePassword: false,
    active: true,
    isAdmin: true,
    twoFactorEnabled: true,
    twoFactorSetupRequired: false,
    collaboratorId: null,
};

/** Un contesto vero (con stato), come quello dell'app: la legenda e i pallini lo leggono insieme. */
const Harness = ({ user }: { user: UserDto }) => {
    const [colors, setColors] = useState<StatusColorMap>(defaultStatusColors);

    return (
        <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, user }}>
            <StatusColorsContext.Provider value={{ colors, setColors }}>
                <StatusColorsCard />
            </StatusColorsContext.Provider>
        </AuthProviderContext.Provider>
    );
};

const group = (label: string) => screen.getByRole("radiogroup", { name: label });
// Una tabella sola per gli stati degli interventi, "Interventi".
const interventionGroup = (label: string) =>
    within(screen.getByRole("table", { name: "Colori di stato: Interventi" })).getByRole("radiogroup", {
        name: label,
    });

beforeEach(() => {
    vi.clearAllMocks();
});

describe("StatusColorsCard", () => {
    it("per ogni significato offre gli otto colori, con quello di oggi scelto", () => {
        render(<Harness user={admin} />);

        const daFatturare = group("Da fatturare");

        expect(within(daFatturare).getAllByRole("radio")).toHaveLength(8);
        expect(within(daFatturare).getByRole("radio", { name: "Giallo" })).toBeChecked();
        expect(within(group("Pagato (contanti o carta)")).getByRole("radio", { name: "Blu" })).toBeChecked();
        expect(screen.getByText("Interventi")).toBeInTheDocument();
        expect(screen.getByText("Contratti")).toBeInTheDocument();
    });

    it("offre anche i colori di Non dovuto (grigio) e Completato (contratto) (viola)", () => {
        render(<Harness user={admin} />);

        expect(within(group("Non dovuto")).getByRole("radio", { name: "Grigio" })).toBeChecked();
        expect(within(group("Completato (contratto)")).getByRole("radio", { name: "Viola" })).toBeChecked();
    });

    it("scegliere un colore lo salva e aggiorna subito la legenda", async () => {
        updateStatusColorSettings.mockResolvedValue({ ...defaultStatusColors, "intervention.toInvoice": "violet" });
        render(<Harness user={admin} />);

        await userEvent.click(within(group("Da fatturare")).getByRole("radio", { name: "Viola" }));

        expect(updateStatusColorSettings).toHaveBeenCalledWith({ "intervention.toInvoice": "violet" });
        await waitFor(() => expect(within(group("Da fatturare")).getByRole("radio", { name: "Viola" })).toBeChecked());
        // La riga d'esempio della voce prende il colore dalla stessa scelta.
        expect(group("Da fatturare").closest("tr")).toHaveAttribute("data-status-color", "violet");
    });

    it("se il salvataggio fallisce torna al colore di prima e lo dice", async () => {
        updateStatusColorSettings.mockRejectedValue(new Error("rete"));
        render(<Harness user={admin} />);

        await userEvent.click(within(interventionGroup("Aperto")).getByRole("radio", { name: "Verde" }));

        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        expect(within(interventionGroup("Aperto")).getByRole("radio", { name: "Rosso" })).toBeChecked();
    });

    it("«Ripristina predefiniti» chiede conferma e, confermato, rimanda tutti i colori di serie", async () => {
        updateStatusColorSettings.mockResolvedValue(defaultStatusColors);
        render(<Harness user={admin} />);

        await userEvent.click(screen.getByRole("button", { name: "Ripristina predefiniti" }));

        // Prima della conferma non parte niente, e il testo dice che vale per tutti.
        const dialog = await screen.findByRole("dialog", { name: "Ripristina colori predefiniti" });
        expect(within(dialog).getByText(/per tutti gli utenti/)).toBeInTheDocument();
        expect(updateStatusColorSettings).not.toHaveBeenCalled();

        await userEvent.click(within(dialog).getByRole("button", { name: "Ripristina" }));

        expect(updateStatusColorSettings).toHaveBeenCalledWith(defaultStatusColors);
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    it("annullando la conferma di «Ripristina predefiniti» non salva niente", async () => {
        render(<Harness user={admin} />);

        await userEvent.click(screen.getByRole("button", { name: "Ripristina predefiniti" }));
        const dialog = await screen.findByRole("dialog", { name: "Ripristina colori predefiniti" });
        await userEvent.click(within(dialog).getByRole("button", { name: "Annulla" }));

        expect(updateStatusColorSettings).not.toHaveBeenCalled();
    });

    it("chi non è amministratore vede la scelta ma non può cambiarla", () => {
        render(<Harness user={{ ...admin, id: 2, isAdmin: false }} />);

        expect(within(group("Da fatturare")).getByRole("radio", { name: "Giallo" })).toBeChecked();
        expect(within(group("Da fatturare")).getByRole("radio", { name: "Viola" })).toBeDisabled();
        expect(screen.queryByRole("button", { name: "Ripristina predefiniti" })).not.toBeInTheDocument();
    });
});
