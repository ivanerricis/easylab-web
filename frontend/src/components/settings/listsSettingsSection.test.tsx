import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import { contractListDefaultsKey } from "@/hooks/useContractListDefaults";
import { interventionListDefaultsKey } from "@/hooks/useInterventionListDefaults";
import ListsSettingsSection from "./listsSettingsSection";

const user = {
    id: 1,
    username: "Ivan",
    createdAt: "2026-01-01T00:00:00.000Z",
    mustChangePassword: false,
    active: true,
    isAdmin: false,
    twoFactorEnabled: false,
    twoFactorSetupRequired: false,
    collaboratorId: 40 as number | null,
};

const renderSection = (collaboratorId: number | null = 40) =>
    render(
        <AuthProviderContext.Provider
            value={{ ...initialAuthProviderState, isLoading: false, user: { ...user, collaboratorId } }}
        >
            <ListsSettingsSection />
        </AuthProviderContext.Provider>
    );

const saved = () => JSON.parse(localStorage.getItem(interventionListDefaultsKey) ?? "null");

/** Le due card hanno le stesse etichette (Stato, Tipo, Ordine): si cerca dentro la card giusta. */
const card = (title: string) => {
    const element = screen.getByRole("heading", { name: title }).closest<HTMLElement>('[data-slot="card"]');

    if (!element) {
        throw new Error(`Card ${title} non trovata`);
    }

    return within(element);
};

const choose = async (label: string, option: string, title = "Interventi") => {
    await userEvent.click(card(title).getByRole("combobox", { name: label }));
    await userEvent.click(await screen.findByRole("option", { name: option }));
};

beforeEach(() => {
    localStorage.clear();
});

describe("ListsSettingsSection", () => {
    it("senza scelte mostra i valori di serie e non offre il ripristino", () => {
        renderSection();

        expect(card("Interventi").getByRole("combobox", { name: "Stato" })).toHaveTextContent("Come di serie");
        expect(card("Interventi").getByRole("combobox", { name: "Tipo" })).toHaveTextContent("Tutti i tipi");
        expect(card("Interventi").getByRole("combobox", { name: "Ordine" })).toHaveTextContent("Più recenti");
        expect(screen.getByRole("switch", { name: "Apri con I miei interventi" })).not.toBeChecked();
        expect(card("Interventi").getByRole("button", { name: "Ripristina predefiniti" })).toBeDisabled();
    });

    it("salva subito stato, tipo, ordine e «I miei»", async () => {
        renderSection();

        await choose("Stato", "Tutti gli stati");
        expect(saved()).toEqual({ status: "all" });

        await choose("Tipo", "Intervento in laboratorio");
        await choose("Ordine", "Cliente (A-Z)");
        await userEvent.click(screen.getByRole("switch", { name: "Apri con I miei interventi" }));

        expect(saved()).toEqual({ status: "all", type: "lab", sort: "customer:asc", mine: true });
    });

    it("«Come di serie», «Tutti i tipi» e l'ordine di serie tolgono il campo", async () => {
        localStorage.setItem(
            interventionListDefaultsKey,
            JSON.stringify({ status: "paid", type: "remote", sort: "customer:asc" })
        );
        renderSection();

        await choose("Stato", "Come di serie");
        await choose("Tipo", "Tutti i tipi");
        await choose("Ordine", "Più recenti");

        expect(localStorage.getItem(interventionListDefaultsKey)).toBeNull();
    });

    it("Ripristina predefiniti cancella le scelte", async () => {
        localStorage.setItem(interventionListDefaultsKey, JSON.stringify({ status: "paid", mine: true }));
        renderSection();

        await userEvent.click(card("Interventi").getByRole("button", { name: "Ripristina predefiniti" }));

        expect(localStorage.getItem(interventionListDefaultsKey)).toBeNull();
        expect(card("Interventi").getByRole("combobox", { name: "Stato" })).toHaveTextContent("Come di serie");
    });

    it("senza collaboratore collegato l'interruttore è spento e spiegato", () => {
        localStorage.setItem(interventionListDefaultsKey, JSON.stringify({ mine: true }));
        renderSection(null);

        const toggle = screen.getByRole("switch", { name: "Apri con I miei interventi" });
        expect(toggle).toBeDisabled();
        expect(toggle).not.toBeChecked();
        expect(screen.getByText(/non ha un collaboratore collegato/)).toBeInTheDocument();
    });

    it("la card Contratti salva tipo, stato e ordine e li ripristina da sola", async () => {
        localStorage.setItem(interventionListDefaultsKey, JSON.stringify({ status: "paid" }));
        renderSection();

        await choose("Tipo", "Noleggio", "Contratti");
        await choose("Stato", "Scaduto", "Contratti");
        await choose("Ordine", "Scadenza più vicina", "Contratti");
        expect(JSON.parse(localStorage.getItem(contractListDefaultsKey) ?? "null")).toEqual({
            type: "rental",
            status: "expired",
            sort: "endDate:asc",
        });

        await userEvent.click(card("Contratti").getByRole("button", { name: "Ripristina predefiniti" }));

        expect(localStorage.getItem(contractListDefaultsKey)).toBeNull();
        // L'altra card non si tocca.
        expect(saved()).toEqual({ status: "paid" });
    });
});
