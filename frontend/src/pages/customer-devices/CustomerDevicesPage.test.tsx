import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

const api = vi.hoisted(() => ({
    listCustomerDevices: vi.fn(),
    createCustomerDevice: vi.fn(),
    updateCustomerDevice: vi.fn(),
    deleteCustomerDevice: vi.fn(),
    listCustomers: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        listCustomerDevices: (...args: unknown[]) => api.listCustomerDevices(...args),
        createCustomerDevice: (...args: unknown[]) => api.createCustomerDevice(...args),
        updateCustomerDevice: (...args: unknown[]) => api.updateCustomerDevice(...args),
        deleteCustomerDevice: (...args: unknown[]) => api.deleteCustomerDevice(...args),
        listCustomers: (...args: unknown[]) => api.listCustomers(...args),
    };
});

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import CustomerDevicesPage from "./CustomerDevicesPage";
import { renderWithProviders } from "@/test/render";
import { setStoredHiddenColumns } from "@/lib/theme";

const device = {
    id: 7,
    type: "nas",
    name: "NAS ufficio",
    serialNumber: "SN-77",
    model: "Synology DS220",
    note: null,
    customerId: 3,
    customerName: "Mario Rossi",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: null,
};

const customer = {
    id: 3,
    kind: "private",
    companyName: null,
    firstName: "Mario",
    lastName: "Rossi",
    phoneNumber: "333 1234567",
    phoneNumberSecondary: null,
    email: null,
    city: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: null,
};

const table = () => screen.getByRole("table");

const renderPage = async () => {
    renderWithProviders(<CustomerDevicesPage />);
    await within(table()).findByText("NAS ufficio");
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // I pulsanti di riga sono nascosti di serie (vedi `useHiddenColumns`): qui servono.
    setStoredHiddenColumns("all-customer-devices", ["!actions"]);
    api.listCustomerDevices.mockResolvedValue({ items: [device], totalItems: 1, page: 1, pageSize: 10, totalPages: 1 });
    api.listCustomers.mockResolvedValue({ items: [customer], totalItems: 1, page: 1, pageSize: 8, totalPages: 1 });
    api.createCustomerDevice.mockResolvedValue({});
    api.updateCustomerDevice.mockResolvedValue({});
    api.deleteCustomerDevice.mockResolvedValue({});
});

describe("CustomerDevicesPage", () => {
    it("elenca i dispositivi di tutti i clienti, senza filtro per cliente, ordinati per nome", async () => {
        await renderPage();

        const params = api.listCustomerDevices.mock.calls[0][0] as Record<string, unknown>;
        expect(params).toMatchObject({ type: "all", sortBy: "name", sortOrder: "asc" });
        expect(params.customerId).toBeUndefined();
        expect(within(table()).getByRole("link", { name: "Mario Rossi" })).toHaveAttribute("href", "/clients/3");
        expect(within(table()).getByText("Synology DS220")).toBeInTheDocument();
    });

    it("filtra per categoria: «Tutte» non restringe, una categoria va al server", async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("combobox", { name: "Categoria" }));
        await userEvent.click(await screen.findByRole("option", { name: "Stampante" }));

        await waitFor(() => {
            expect(api.listCustomerDevices).toHaveBeenLastCalledWith(expect.objectContaining({ type: "printer" }));
        });

        await userEvent.click(screen.getByRole("combobox", { name: "Categoria" }));
        await userEvent.click(await screen.findByRole("option", { name: "Tutte" }));

        await waitFor(() => {
            expect(api.listCustomerDevices).toHaveBeenLastCalledWith(expect.objectContaining({ type: "all" }));
        });
    });

    it("offre «Tutte» e le otto categorie, nell'ordine dei menu", async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("combobox", { name: "Categoria" }));
        const options = (await screen.findAllByRole("option")).map((option) => option.textContent);

        expect(options).toEqual([
            "Tutte",
            "PC Desktop",
            "Notebook",
            "Server",
            "NAS",
            "Stampante",
            "Fotocopiatrice",
            "Firewall",
            "Registratore di cassa",
        ]);
    });

    it("ordina per cliente dall'intestazione", async () => {
        await renderPage();

        await userEvent.click(within(table()).getByRole("button", { name: /Cliente/ }));

        await waitFor(() => {
            expect(api.listCustomerDevices).toHaveBeenLastCalledWith(
                expect.objectContaining({ sortBy: "customer", sortOrder: "asc" })
            );
        });
    });

    it("ordina per marca e modello e per numero di serie dalle intestazioni", async () => {
        await renderPage();

        await userEvent.click(within(table()).getByRole("button", { name: /Marca e modello/ }));
        await waitFor(() => {
            expect(api.listCustomerDevices).toHaveBeenLastCalledWith(
                expect.objectContaining({ sortBy: "model", sortOrder: "asc" })
            );
        });

        await userEvent.click(within(table()).getByRole("button", { name: /Numero di serie/ }));
        await waitFor(() => {
            expect(api.listCustomerDevices).toHaveBeenLastCalledWith(
                expect.objectContaining({ sortBy: "serialNumber", sortOrder: "asc" })
            );
        });
    });

    it("modifica il dispositivo col nome del cliente nella descrizione", async () => {
        await renderPage();

        await userEvent.click(within(table()).getByRole("button", { name: "Modifica dispositivo NAS ufficio" }));
        const dialog = screen.getByRole("dialog", { name: "Modifica dispositivo" });

        expect(dialog).toHaveAccessibleDescription("Dispositivo di Mario Rossi");
        // Il cliente non si cambia: nella modifica non c'è la casella.
        expect(within(dialog).queryByLabelText(/Cliente/)).not.toBeInTheDocument();
    });

    it("elimina dopo aver digitato ELIMINA", async () => {
        await renderPage();

        await userEvent.click(within(table()).getByRole("button", { name: "Elimina dispositivo NAS ufficio" }));
        const dialog = screen.getByRole("dialog", { name: "Elimina dispositivo" });
        await userEvent.type(within(dialog).getByLabelText("Digita ELIMINA per confermare"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() => {
            expect(api.deleteCustomerDevice).toHaveBeenCalledWith(7);
        });
    });

    it("Invio sulla riga (come il doppio click) apre la modifica", async () => {
        await renderPage();

        fireEvent.keyDown(within(table()).getAllByRole("row")[1], { key: "Enter" });

        expect(await screen.findByRole("dialog", { name: "Modifica dispositivo" })).toBeInTheDocument();
    });

    it("crea un dispositivo scegliendo il cliente fra i suggerimenti", async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Nuovo dispositivo" }));
        const dialog = screen.getByRole("dialog", { name: "Nuovo dispositivo" });

        // Senza cliente il dialogo non salva.
        await userEvent.type(within(dialog).getByLabelText(/^Nome/), "Notebook Anna");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));
        expect(await within(dialog).findByText("Seleziona il cliente")).toBeInTheDocument();
        expect(api.createCustomerDevice).not.toHaveBeenCalled();

        await userEvent.type(within(dialog).getByLabelText(/^Cliente/), "Rossi");
        await userEvent.click(await screen.findByRole("option", { name: /Mario Rossi/ }));
        await userEvent.click(within(dialog).getByLabelText(/^Tipo/));
        await userEvent.click(await screen.findByRole("option", { name: "Notebook" }));
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.createCustomerDevice).toHaveBeenCalledWith({
                customerId: 3,
                type: "notebook",
                name: "Notebook Anna",
                serialNumber: null,
                model: null,
                installDate: null,
                note: null,
            });
        });
    }, 20_000);
});
