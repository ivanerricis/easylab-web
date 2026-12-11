import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const listPurchases = vi.fn();
const createPurchase = vi.fn();
const updatePurchase = vi.fn();
const deletePurchase = vi.fn();
const removePurchases = vi.fn();
const restorePurchases = vi.fn();
const getPurchaseRetention = vi.fn();

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        listPurchases: (...args: unknown[]) => listPurchases(...args),
        createPurchase: (...args: unknown[]) => createPurchase(...args),
        updatePurchase: (...args: unknown[]) => updatePurchase(...args),
        deletePurchase: (...args: unknown[]) => deletePurchase(...args),
        removePurchases: (...args: unknown[]) => removePurchases(...args),
        restorePurchases: (...args: unknown[]) => restorePurchases(...args),
        getPurchaseRetention: (...args: unknown[]) => getPurchaseRetention(...args),
        listCustomers: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
    };
});

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));

vi.mock("sonner", () => ({ toast }));

import PurchasesPage from "./PurchasesPage";
import { renderWithProviders } from "@/test/render";

const item = (id: number, material: string, extra: Record<string, unknown> = {}) => ({
    id,
    material,
    quantity: 1,
    note: null,
    customerId: null,
    customer: null,
    createdByUserId: 7,
    createdBy: "Ivan",
    removedAt: null,
    removedByUserId: null,
    removedBy: null,
    createdAt: "2026-11-30T10:00:00.000Z",
    updatedAt: null,
    ...extra,
});

const toner = item(1, "Toner nero", { quantity: 2, customerId: 5, customer: "Mario Rossi", note: "Per la stampante" });
const cavo = item(2, "Cavo HDMI");
const mouse = item(3, "Mouse");

const page = (items: unknown[]) => ({ items, totalItems: items.length, page: 1, pageSize: 10, totalPages: 1 });

const renderPage = (route = "/purchases") => renderWithProviders(<PurchasesPage />, { route });

/** Le righe della tabella (le schede su mobile sono nel DOM ma hanno un altro ruolo). */
const table = () => screen.getByRole("table");

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    listPurchases.mockResolvedValue(page([toner, cavo, mouse]));
    createPurchase.mockResolvedValue(item(9, "Nuova"));
    removePurchases.mockImplementation(async (ids: number[]) => ids);
    restorePurchases.mockImplementation(async (ids: number[]) => ids);
    deletePurchase.mockResolvedValue(item(2, "Cavo HDMI"));
    getPurchaseRetention.mockResolvedValue({ historyDays: 45 });
});

describe("PurchasesPage: lista", () => {
    it("carica la lista in vista attiva e mostra materiale, quantità, cliente e note", async () => {
        renderPage();

        expect(await within(table()).findByText("Toner nero")).toBeInTheDocument();
        expect(listPurchases).toHaveBeenCalledWith(expect.objectContaining({ view: "active", search: "" }));
        expect(within(table()).getByRole("link", { name: "Mario Rossi" })).toHaveAttribute("href", "/clients/5");
        expect(within(table()).getByText("Per la stampante")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Da acquistare" })).toBeInTheDocument();
    });

    it("non ha un sottotitolo sotto il titolo", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        expect(screen.getByRole("heading", { name: "Da acquistare" }).nextElementSibling).toBeNull();
    });

    it("lista vuota: dice che non c'è niente da acquistare", async () => {
        listPurchases.mockResolvedValue(page([]));
        renderPage();

        expect(await screen.findAllByText("Nessun materiale da acquistare.")).not.toHaveLength(0);
    });
});

describe("PurchasesPage: riga veloce", () => {
    it("Invio crea la voce con quantità 1, svuota il campo, lo tiene a fuoco e ricarica la lista", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");
        const input = screen.getByRole("textbox", { name: "Aggiungi materiale" });

        await userEvent.type(input, "  Carta A4  {Enter}");

        await waitFor(() => expect(createPurchase).toHaveBeenCalledWith({ material: "Carta A4", quantity: 1 }));
        expect(input).toHaveValue("");
        expect(input).toHaveFocus();
        await waitFor(() => expect(listPurchases).toHaveBeenCalledTimes(2));
    });

    it("Invio su un campo vuoto non crea niente", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.type(screen.getByRole("textbox", { name: "Aggiungi materiale" }), "   {Enter}");

        expect(createPurchase).not.toHaveBeenCalled();
    });

    it("se la creazione fallisce il testo torna nel campo e c'è un avviso", async () => {
        createPurchase.mockRejectedValue(new Error("boom"));
        renderPage();
        await within(table()).findByText("Toner nero");
        const input = screen.getByRole("textbox", { name: "Aggiungi materiale" });

        await userEvent.type(input, "Toner{Enter}");

        await waitFor(() => expect(toast.error).toHaveBeenCalled());
        expect(input).toHaveValue("Toner");
    });

    it("il pulsante «Aggiungi» crea la voce e tiene il campo a fuoco; è spento a campo vuoto", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");
        const input = screen.getByRole("textbox", { name: "Aggiungi materiale" });
        const addButton = screen.getByRole("button", { name: "Aggiungi" });
        expect(addButton).toBeDisabled();

        await userEvent.type(input, "Carta A4");
        expect(addButton).toBeEnabled();
        await userEvent.click(addButton);

        await waitFor(() => expect(createPurchase).toHaveBeenCalledWith({ material: "Carta A4", quantity: 1 }));
        expect(input).toHaveValue("");
        expect(input).toHaveFocus();
        expect(addButton).toBeDisabled();
    });

    it("il tasto n porta il cursore sulla riga veloce", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.keyboard("n");

        expect(screen.getByRole("textbox", { name: "Aggiungi materiale" })).toHaveFocus();
    });
});

describe("PurchasesPage: togliere dalla lista", () => {
    it("il pulsante compare con una voce scelta e conta le voci", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        expect(screen.queryByRole("button", { name: /Togli dalla lista \(/ })).not.toBeInTheDocument();

        await userEvent.click(within(table()).getByRole("checkbox", { name: "Seleziona Toner nero" }));
        await userEvent.click(within(table()).getByRole("checkbox", { name: "Seleziona Mouse" }));

        expect(screen.getByRole("button", { name: "Togli dalla lista (2)" })).toBeInTheDocument();
    });

    it("toglie le voci scelte senza chiedere «ELIMINA», e «Annulla» le rimette", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.click(within(table()).getByRole("checkbox", { name: "Seleziona Toner nero" }));
        await userEvent.click(within(table()).getByRole("checkbox", { name: "Seleziona Mouse" }));
        await userEvent.click(screen.getByRole("button", { name: "Togli dalla lista (2)" }));

        await waitFor(() => expect(removePurchases).toHaveBeenCalledWith([1, 3]));
        await waitFor(() => expect(toast.success).toHaveBeenCalled());
        expect(screen.queryByRole("textbox", { name: "Digita" })).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: /Togli dalla lista \(/ })).not.toBeInTheDocument();

        const [message, options] = toast.success.mock.calls[0] as [
            string,
            { action: { label: string; onClick: () => void } },
        ];
        expect(message).toBe("2 voci tolte dalla lista");
        expect(options.action.label).toBe("Annulla");

        options.action.onClick();

        await waitFor(() => expect(restorePurchases).toHaveBeenCalledWith([1, 3]));
    });

    it("l'azione di riga «Togli dalla lista» toglie quella voce", async () => {
        renderPage();
        await within(table()).findByText("Cavo HDMI");

        await userEvent.click(within(table()).getByRole("button", { name: "Togli dalla lista Cavo HDMI" }));

        await waitFor(() => expect(removePurchases).toHaveBeenCalledWith([2]));
    });

    it("«seleziona tutte» sceglie le righe della pagina", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.click(within(table()).getByRole("checkbox", { name: "Seleziona tutte le righe" }));

        expect(screen.getByRole("button", { name: "Togli dalla lista (3)" })).toBeInTheDocument();
    });
});

describe("PurchasesPage: storico", () => {
    const removed = item(4, "Cartuccia", {
        removedAt: "2026-11-29T15:30:00.000Z",
        removedBy: "Tommaso",
        removedByUserId: 8,
    });

    beforeEach(() => {
        listPurchases.mockImplementation(async (params: { view?: string }) =>
            page(params.view === "history" ? [removed] : [toner, cavo, mouse])
        );
    });

    it("«Mostra storico» carica le voci tolte, barrate, con chi le ha tolte e la nota sui giorni", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.click(screen.getByRole("button", { name: "Mostra storico" }));

        const struck = await within(table()).findByText("Cartuccia");
        expect(struck).toHaveClass("line-through");
        expect(listPurchases).toHaveBeenLastCalledWith(expect.objectContaining({ view: "history" }));
        expect(within(table()).getByText(/Tolta da Tommaso il /)).toBeInTheDocument();
        expect(await screen.findByText("Le voci tolte si cancellano dopo 45 giorni.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Nascondi storico" })).toHaveAttribute("aria-pressed", "true");
    });

    it("nello storico non ci sono né la riga veloce né le caselle di selezione", async () => {
        renderPage("/purchases?view=history");
        await within(table()).findByText("Cartuccia");

        expect(screen.queryByRole("textbox", { name: "Aggiungi materiale" })).not.toBeInTheDocument();
        expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    });

    it("«Rimetti in lista» rimette la voce al suo posto", async () => {
        renderPage("/purchases?view=history");
        await within(table()).findByText("Cartuccia");

        await userEvent.click(within(table()).getByRole("button", { name: "Rimetti in lista Cartuccia" }));

        await waitFor(() => expect(restorePurchases).toHaveBeenCalledWith([4]));
        expect(toast.success).toHaveBeenCalledWith("Voce rimessa in lista");
    });

    it("«Elimina definitivamente» chiede di digitare ELIMINA e poi cancella la voce", async () => {
        renderPage("/purchases?view=history");
        await within(table()).findByText("Cartuccia");

        await userEvent.click(within(table()).getByRole("button", { name: "Elimina definitivamente Cartuccia" }));

        const dialog = await screen.findByRole("dialog");
        const confirm = within(dialog).getByRole("button", { name: "Elimina" });
        expect(confirm).toBeDisabled();

        await userEvent.type(within(dialog).getByRole("textbox"), "ELIMINA");
        await userEvent.click(confirm);

        await waitFor(() => expect(deletePurchase).toHaveBeenCalledWith(4));
    });
});

describe("PurchasesPage: modifica", () => {
    it("il tasto «Modifica» apre il dialogo con i valori della voce e salva", async () => {
        updatePurchase.mockResolvedValue(toner);
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.click(within(table()).getByRole("button", { name: "Modifica Toner nero" }));

        const dialog = await screen.findByRole("dialog");
        const quantity = within(dialog).getByLabelText(/Quantità/);
        expect(within(dialog).getByLabelText(/Materiale/)).toHaveValue("Toner nero");
        expect(quantity).toHaveValue(2);

        await userEvent.clear(quantity);
        await userEvent.type(quantity, "5");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() =>
            expect(updatePurchase).toHaveBeenCalledWith(1, {
                material: "Toner nero",
                quantity: 5,
                customerId: 5,
                note: "Per la stampante",
            })
        );
    });

    it("non salva una quantità non valida e mostra l'errore sotto il campo", async () => {
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.click(within(table()).getByRole("button", { name: "Modifica Toner nero" }));
        const dialog = await screen.findByRole("dialog");
        const quantity = within(dialog).getByLabelText(/Quantità/);

        await userEvent.clear(quantity);
        await userEvent.type(quantity, "0");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        expect(await within(dialog).findByText(/almeno 1/)).toBeInTheDocument();
        expect(updatePurchase).not.toHaveBeenCalled();
    });

    it("svuotare il cliente lo toglie dalla voce", async () => {
        updatePurchase.mockResolvedValue(toner);
        renderPage();
        await within(table()).findByText("Toner nero");

        await userEvent.click(within(table()).getByRole("button", { name: "Modifica Toner nero" }));
        const dialog = await screen.findByRole("dialog");

        await userEvent.clear(within(dialog).getByRole("combobox"));
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() =>
            expect(updatePurchase).toHaveBeenCalledWith(1, expect.objectContaining({ customerId: null }))
        );
    });
});
