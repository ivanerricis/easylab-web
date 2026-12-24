import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

const api = vi.hoisted(() => ({
    getCustomer: vi.fn(),
    listInterventions: vi.fn(),
    updateCustomer: vi.fn(),
    deleteCustomer: vi.fn(),
    listDevices: vi.fn(),
    listIssues: vi.fn(),
    listCollaborators: vi.fn(),
    listCustomers: vi.fn(),
    listContracts: vi.fn(),
    createContract: vi.fn(),
    listContractPackages: vi.fn(),
    deleteIntervention: vi.fn(),
    sendInterventionEmail: vi.fn(),
    deleteContract: vi.fn(),
    listCustomerDevices: vi.fn(),
    createCustomerDevice: vi.fn(),
    updateCustomerDevice: vi.fn(),
    deleteCustomerDevice: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        getCustomer: (...args: unknown[]) => api.getCustomer(...args),
        listInterventions: (...args: unknown[]) => api.listInterventions(...args),
        updateCustomer: (...args: unknown[]) => api.updateCustomer(...args),
        deleteCustomer: (...args: unknown[]) => api.deleteCustomer(...args),
        listDevices: (...args: unknown[]) => api.listDevices(...args),
        listIssues: (...args: unknown[]) => api.listIssues(...args),
        listCollaborators: (...args: unknown[]) => api.listCollaborators(...args),
        listCustomers: (...args: unknown[]) => api.listCustomers(...args),
        listContracts: (...args: unknown[]) => api.listContracts(...args),
        createContract: (...args: unknown[]) => api.createContract(...args),
        listContractPackages: (...args: unknown[]) => api.listContractPackages(...args),
        deleteIntervention: (...args: unknown[]) => api.deleteIntervention(...args),
        sendInterventionEmail: (...args: unknown[]) => api.sendInterventionEmail(...args),
        deleteContract: (...args: unknown[]) => api.deleteContract(...args),
        listCustomerDevices: (...args: unknown[]) => api.listCustomerDevices(...args),
        createCustomerDevice: (...args: unknown[]) => api.createCustomerDevice(...args),
        updateCustomerDevice: (...args: unknown[]) => api.updateCustomerDevice(...args),
        deleteCustomerDevice: (...args: unknown[]) => api.deleteCustomerDevice(...args),
        getInterventionPrintUrl: (id: number) => `/api/interventions/${id}/print`,
        getContractPrintUrl: (id: number) => `/api/contracts/${id}/print`,
        getCustomerContractsPrintUrl: (id: number) => `/api/customers/${id}/contracts/print`,
        getCustomerInterventionsPrintUrl: (id: number) => `interventions:${id}`,
    };
});

// Il tab File ha il suo test (`customer-files-section.test.tsx`): qui basta il numero sulla tab.
vi.mock("@/lib/api/customerFiles", async () => {
    const actual = await vi.importActual<typeof import("@/lib/api/customerFiles")>("@/lib/api/customerFiles");
    return {
        ...actual,
        getCustomerFileCount: vi.fn().mockResolvedValue(0),
        listCustomerFiles: vi.fn().mockResolvedValue({ path: [], folders: [], files: [] }),
    };
});

const openPrintWindow = vi.fn();

vi.mock("@/lib/utils", async () => {
    const actual = await vi.importActual<typeof import("@/lib/utils")>("@/lib/utils");
    return { ...actual, openPrintWindow: (...args: unknown[]) => openPrintWindow(...args) };
});

const toastError = vi.fn();

vi.mock("sonner", () => ({ toast: { error: (...args: unknown[]) => toastError(...args), success: vi.fn() } }));

import CustomerPage from "./CustomerPage";
import { renderWithProviders } from "@/test/render";

const page = (items: unknown[]) => ({ items, totalItems: items.length, page: 1, pageSize: 10, totalPages: 1 });

const renderPage = async (route: string, path: string) => {
    renderWithProviders(<CustomerPage />, { route, path });
    await screen.findByRole("heading", { level: 1, name: "Mario Rossi" });
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    api.listDevices.mockResolvedValue([]);
    api.listIssues.mockResolvedValue([]);
    api.listCollaborators.mockResolvedValue([]);
    api.listCustomers.mockResolvedValue(page([]));
    api.listContractPackages.mockResolvedValue([]);
    api.listCustomerDevices.mockResolvedValue(
        page([
            {
                id: 5,
                type: "server",
                name: "Server NAS",
                serialNumber: "SN-1",
                model: "Synology DS220",
                note: "Sala server",
                customerId: 3,
                createdAt: "2026-06-01T10:00:00.000Z",
                updatedAt: null,
            },
        ])
    );
    api.listContracts.mockResolvedValue(
        page([
            {
                id: 21,
                type: "assistance",
                status: "active",
                effectiveStatus: "active",
                termMonths: 12,
                billingMonths: null,
                devices: [{ id: 5, type: "server", name: "Server NAS", serialNumber: "SN-1", model: null }],
                note: null,
                startDate: "2026-06-01",
                endDate: "2027-06-01",
                customerId: 3,
                customerName: "Mario Rossi",
                providerId: 8,
                providerName: "Rossi Informatica",
                assistance: {
                    package: "remote_20",
                    name: "Assistenza Remota Pack 20",
                    includedHours: 20,
                    priceCents: 40000,
                    period: "month",
                    priority: 4,
                    typology: "Teleassistenza, solo software",
                    coveredInterventionTypes: ["remote"],
                },
                createdAt: "2026-06-01T10:00:00.000Z",
                updatedAt: null,
            },
        ])
    );
    api.getCustomer.mockResolvedValue({
        id: 3,
        firstName: "Mario",
        lastName: "Rossi",
        phoneNumber: "333",
        phoneNumberSecondary: null,
        email: "mario@example.com",
        city: null,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: null,
    });
    api.listInterventions.mockResolvedValue(
        page([
            {
                id: 9,
                type: "material_delivery",
                status: "completed",
                customer: "Mario Rossi",
                collaborator: "Luca",
                interventionDate: "2026-09-02",
                startTime: null,
                endTime: null,
                createdAt: "2026-09-01T10:00:00.000Z",
            },
            {
                id: 5,
                type: "lab",
                status: "scheduled",
                customer: "Mario Rossi",
                collaborator: null,
                device: "Notebook",
                issue: "Schermo rotto",
                interventionDate: "2026-09-01",
                startTime: null,
                endTime: null,
                createdAt: "2026-09-01T10:00:00.000Z",
            },
        ])
    );
});

describe("CustomerPage", () => {
    it("mostra i dati del cliente e i suoi interventi, quelli in laboratorio compresi", async () => {
        await renderPage("/clients/3", "/clients/:id");

        expect(document.title).toBe("Interventi di Mario Rossi · EasyLab");
        expect(screen.getByText("mario@example.com")).toBeInTheDocument();
        expect(screen.getByRole("tab", { name: /^Interventi/ })).toHaveAttribute("aria-selected", "true");
        expect(screen.queryByRole("tab", { name: "Report" })).not.toBeInTheDocument();
        expect(api.listInterventions).toHaveBeenCalledWith(expect.objectContaining({ customerId: 3, status: "all" }));
        expect(
            await within(within(screen.getByRole("tabpanel")).getByRole("table")).findByText(
                "Intervento in laboratorio"
            )
        ).toBeInTheDocument();
    });

    /** L'indirizzo dice il tab: i collegamenti salvati e il ricaricamento non lo perdono. */
    it("apre il tab degli interventi anche dall'indirizzo esplicito", async () => {
        await renderPage("/clients/3/interventions", "/clients/:id/interventions");

        expect(screen.getByRole("tab", { name: /^Interventi/ })).toHaveAttribute("aria-selected", "true");
        expect(document.title).toBe("Interventi di Mario Rossi · EasyLab");
        expect(screen.getByRole("button", { name: "Stampa resoconto interventi" })).toBeInTheDocument();
    });

    it("telefono ed email sono collegamenti tel: e mailto:", async () => {
        await renderPage("/clients/3", "/clients/:id");

        expect(await screen.findByRole("link", { name: "333" })).toHaveAttribute("href", "tel:333");
        expect(screen.getByRole("link", { name: "mario@example.com" })).toHaveAttribute(
            "href",
            "mailto:mario@example.com"
        );
        expect(screen.getByText("Telefono")).toBeInTheDocument();
    });

    it("per un'azienda il telefono è quello del referente", async () => {
        api.getCustomer.mockResolvedValueOnce({
            id: 3,
            kind: "company",
            companyName: "Rossi Srl",
            firstName: "Mario",
            lastName: "Rossi",
            phoneNumber: "333",
            phoneNumberSecondary: null,
            email: null,
            city: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: null,
        });
        renderWithProviders(<CustomerPage />, { route: "/clients/3", path: "/clients/:id" });

        expect(await screen.findByText("Telefono referente")).toBeInTheDocument();
    });

    it("un privato ha la card «Tipo» e nessun referente", async () => {
        await renderPage("/clients/3", "/clients/:id");

        const tipo = (await screen.findAllByText("Tipo"))
            .map((element) => element.closest("[data-slot='detail-stat']"))
            .find((card) => card != null) as HTMLElement;
        expect(within(tipo).getByText("Privato")).toBeInTheDocument();
        expect(screen.queryByText("Referente")).not.toBeInTheDocument();
    });

    it("un'azienda ha «Tipo: Azienda» e il referente con nome e cognome", async () => {
        api.getCustomer.mockResolvedValueOnce({
            id: 3,
            kind: "company",
            companyName: "Rossi Srl",
            firstName: "Mario",
            lastName: "Bianchi",
            phoneNumber: "333",
            phoneNumberSecondary: null,
            email: null,
            city: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: null,
        });
        renderWithProviders(<CustomerPage />, { route: "/clients/3", path: "/clients/:id" });

        await screen.findByText("Referente");
        expect(screen.getAllByText("Azienda").length).toBeGreaterThan(0);
        const referente = screen.getByText("Referente").closest("[data-slot='detail-stat']") as HTMLElement;
        expect(within(referente).getByText("Mario Bianchi")).toBeInTheDocument();
    });

    it("un'azienda senza nome del referente mostra un trattino", async () => {
        api.getCustomer.mockResolvedValueOnce({
            id: 3,
            kind: "company",
            companyName: "Rossi Srl",
            firstName: null,
            lastName: null,
            phoneNumber: null,
            phoneNumberSecondary: null,
            email: null,
            city: null,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: null,
        });
        renderWithProviders(<CustomerPage />, { route: "/clients/3", path: "/clients/:id" });

        const referente = (await screen.findByText("Referente")).closest("[data-slot='detail-stat']") as HTMLElement;
        expect(within(referente).getByText("-")).toBeInTheDocument();
    });

    it("la ricerca dei dispositivi interroga il server e toglie il numero dalla tab", async () => {
        await renderPage("/clients/3/devices", "/clients/:id/devices");
        await screen.findByRole("tab", { name: "Dispositivi: 1" });

        await userEvent.type(screen.getByRole("searchbox", { name: "Cerca tra i dispositivi del cliente" }), "nas");

        // Pausa di battitura più indirizzo: a macchina carica il secondo predefinito non basta.
        await waitFor(
            () =>
                expect(api.listCustomerDevices).toHaveBeenLastCalledWith(
                    expect.objectContaining({ customerId: 3, search: "nas", type: "all" })
                ),
            { timeout: 8000 }
        );
        // Il totale filtrato non è il numero dei dispositivi del cliente: la tab non lo scrive.
        await waitFor(() => expect(screen.getByRole("tab", { name: "Dispositivi" })).toBeInTheDocument());
    });

    it("il filtro per tipo dei dispositivi manda il tipo al server", async () => {
        await renderPage("/clients/3/devices", "/clients/:id/devices");
        await screen.findByRole("tab", { name: "Dispositivi: 1" });

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra i dispositivi per tipo" }));
        await userEvent.click(await screen.findByRole("option", { name: "Firewall" }));

        await waitFor(() =>
            expect(api.listCustomerDevices).toHaveBeenLastCalledWith(
                expect.objectContaining({ customerId: 3, type: "firewall" })
            )
        );
    });

    it("con un filtro che non trova niente non propone «Aggiungi dispositivo»", async () => {
        await renderPage("/clients/3/devices", "/clients/:id/devices");
        await screen.findAllByText("Server NAS");
        api.listCustomerDevices.mockResolvedValue(page([]));

        await userEvent.type(screen.getByRole("searchbox", { name: "Cerca tra i dispositivi del cliente" }), "zzz");

        const empty = await screen.findAllByText("Nessun dispositivo corrisponde alla ricerca.", {}, { timeout: 8000 });
        expect(empty[0]).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Aggiungi dispositivo" })).not.toBeInTheDocument();
    });

    it("gli interventi del cliente hanno le azioni di riga", async () => {
        api.sendInterventionEmail.mockResolvedValue({ message: "Email inviata a mario@example.com" });
        await renderPage("/clients/3/interventions", "/clients/:id/interventions");

        const panel = screen.getByRole("tabpanel");
        for (const action of ["Modifica", "Stampa", "Invia email", "Elimina"]) {
            expect(
                (await within(panel).findAllByRole("button", { name: `${action} intervento 9` })).length
            ).toBeGreaterThan(0);
        }
        await userEvent.click(within(panel).getAllByRole("button", { name: "Invia email intervento 9" })[0]);
        const dialog = await screen.findByRole("dialog");
        await userEvent.click(within(dialog).getByRole("button", { name: "Invia" }));

        await waitFor(() => expect(api.sendInterventionEmail).toHaveBeenCalledWith(9));
    });

    it("cambiando tab cambia l'indirizzo, senza aggiungere voci alla cronologia", async () => {
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(screen.getByRole("tab", { name: /^Contratti/ }));

        expect(navigate).toHaveBeenCalledWith("/clients/3/contracts", { replace: true });
    });

    it("la stampa degli interventi parte dal dialogo con l'intervallo", async () => {
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(screen.getByRole("button", { name: "Stampa resoconto interventi" }));
        await userEvent.click(screen.getByRole("button", { name: "Stampa" }));
        await userEvent.click(screen.getByRole("button", { name: "Stampa tutto" }));

        expect(openPrintWindow).toHaveBeenCalledWith("interventions:3");
    });

    it("sul tab interventi la stampa apre ancora il dialogo con l'intervallo", async () => {
        await renderPage("/clients/3/interventions", "/clients/:id/interventions");

        await userEvent.click(screen.getByRole("button", { name: "Stampa resoconto interventi" }));

        expect(await screen.findByRole("dialog")).toBeInTheDocument();
        expect(openPrintWindow).not.toHaveBeenCalled();
    });

    it("modifica i dati del cliente dalla scheda", async () => {
        api.updateCustomer.mockImplementation(async (id: number, payload: object) => ({
            ...(await api.getCustomer.mock.results[0].value),
            ...payload,
            id,
        }));
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(screen.getByRole("button", { name: "Modifica cliente" }));
        const dialog = await screen.findByRole("dialog");
        const city = within(dialog).getByLabelText(/Località/);
        await userEvent.type(city, "  Roma ");
        // Il telefono di prova ("333") ha troppe poche cifre: in modifica va corretto prima di salvare.
        await userEvent.click(within(dialog).getByRole("button", { name: /Salva/ }));
        expect(api.updateCustomer).not.toHaveBeenCalled();
        const phone = within(dialog).getByLabelText(/Telefono 1/);
        await userEvent.clear(phone);
        await userEvent.type(phone, "333 1234567");
        await userEvent.click(within(dialog).getByRole("button", { name: /Salva/ }));

        await waitFor(() => {
            expect(api.updateCustomer).toHaveBeenCalledWith(
                3,
                expect.objectContaining({ city: "Roma", lastName: "Rossi", phoneNumber: "333 1234567" })
            );
        });
        expect(await screen.findByText("Roma")).toBeInTheDocument();
    });

    /** Il cliente della scheda è già scritto e già risolto: il modulo non risulta modificato. */
    it.each([
        ["Nuovo intervento in laboratorio", "Nuovo intervento"],
        ["Nuovo intervento (sede, remoto, consegna)", "Nuovo intervento"],
    ])('"%s" apre il dialogo con il cliente già compilato', async (item, dialogTitle) => {
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(
            screen.getByRole("button", { name: "Nuovo intervento, intervento in laboratorio, contratto o dispositivo" })
        );
        await userEvent.click(await screen.findByRole("menuitem", { name: item }));

        const dialog = await screen.findByRole("dialog", { name: dialogTitle });
        expect(within(dialog).getByLabelText(/^Cliente/)).toHaveValue("Mario Rossi - 333");

        // Chiudere senza toccare nulla non chiede conferma: il cliente precompilato non è una modifica.
        await userEvent.keyboard("{Escape}");
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
    });

    it("elenca i dispositivi del cliente nella quarta tab, con la stampa spenta al suo posto", async () => {
        await renderPage("/clients/3/devices", "/clients/:id/devices");

        expect(screen.getByRole("tab", { name: /^Dispositivi/ })).toHaveAttribute("aria-selected", "true");
        expect(document.title).toBe("Dispositivi di Mario Rossi · EasyLab");
        expect(api.listCustomerDevices).toHaveBeenCalledWith(expect.objectContaining({ customerId: 3 }));
        const table = within(screen.getByRole("tabpanel")).getByRole("table");
        expect(await within(table).findByText("Server NAS")).toBeInTheDocument();
        expect(within(table).getByText("Server")).toBeInTheDocument();
        expect(within(table).getByText("Synology DS220")).toBeInTheDocument();
        expect(within(table).getByText("SN-1")).toBeInTheDocument();
        expect(within(table).getByText("Sala server")).toBeInTheDocument();
        // Il pulsante non sparisce (Modifica ed Elimina non devono spostarsi): resta, spento.
        expect(screen.getByRole("button", { name: /^Stampa/ })).toBeDisabled();
    });

    it("mostra i numeri accanto alle tab quando sono noti", async () => {
        await renderPage("/clients/3", "/clients/:id");

        expect(await screen.findByRole("tab", { name: "Interventi: 2" })).toBeInTheDocument();
        expect(await screen.findByRole("tab", { name: "Contratti: 1" })).toBeInTheDocument();
        expect(await screen.findByRole("tab", { name: "Dispositivi: 1" })).toBeInTheDocument();
    });

    it("con un filtro attivo non scrive il numero di interventi, che sarebbe quello filtrato", async () => {
        await renderPage("/clients/3", "/clients/:id");
        await screen.findByRole("tab", { name: "Interventi: 2" });

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra gli interventi per stato" }));
        await userEvent.click(await screen.findByRole("option", { name: "Pagato" }));

        await waitFor(() => expect(screen.getByRole("tab", { name: "Interventi" })).toBeInTheDocument());
    });

    it('a dispositivi vuoti propone "Aggiungi dispositivo", che apre il dialogo di creazione', async () => {
        api.listCustomerDevices.mockResolvedValue(page([]));
        await renderPage("/clients/3/devices", "/clients/:id/devices");

        await userEvent.click(await screen.findByRole("button", { name: "Aggiungi dispositivo" }));

        expect(await screen.findByRole("dialog", { name: "Nuovo dispositivo" })).toBeInTheDocument();
    });

    it('a contratti vuoti propone "Aggiungi contratto"', async () => {
        api.listContracts.mockResolvedValue(page([]));
        await renderPage("/clients/3/contracts", "/clients/:id/contracts");

        await userEvent.click(await screen.findByRole("button", { name: "Aggiungi contratto" }));

        expect(await screen.findByRole("dialog", { name: "Nuovo contratto" })).toBeInTheDocument();
    });

    it("la conferma di eliminazione dice cosa ha collegato il cliente", async () => {
        await renderPage("/clients/3", "/clients/:id");
        await screen.findByRole("tab", { name: "Dispositivi: 1" });

        await userEvent.click(screen.getByRole("button", { name: "Elimina cliente" }));

        expect(await screen.findByRole("dialog")).toHaveTextContent(
            "Ha collegati 2 interventi, 1 contratto e 1 dispositivo"
        );
    });

    it("un rifiuto del server all'eliminazione del cliente mostra il suo messaggio", async () => {
        api.deleteCustomer.mockRejectedValue({
            isAxiosError: true,
            response: {
                data: { message: "Impossibile eliminare il cliente: è ancora associato a uno o più interventi." },
            },
        });
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(screen.getByRole("button", { name: "Elimina cliente" }));
        const dialog = await screen.findByRole("dialog");
        await userEvent.type(within(dialog).getByRole("textbox"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() =>
            expect(toastError).toHaveBeenCalledWith(
                "Impossibile eliminare il cliente: è ancora associato a uno o più interventi."
            )
        );
    });

    it("la tab Dispositivi cambia l'indirizzo senza aggiungere voci alla cronologia", async () => {
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(screen.getByRole("tab", { name: /^Dispositivi/ }));

        expect(navigate).toHaveBeenCalledWith("/clients/3/devices", { replace: true });
    });

    it('"Nuovo dispositivo" crea un dispositivo del cliente della scheda e ricarica la lista', async () => {
        api.createCustomerDevice.mockResolvedValue({ id: 8 });
        await renderPage("/clients/3/devices", "/clients/:id/devices");

        await userEvent.click(
            screen.getByRole("button", { name: "Nuovo intervento, intervento in laboratorio, contratto o dispositivo" })
        );
        await userEvent.click(await screen.findByRole("menuitem", { name: "Nuovo dispositivo" }));
        const dialog = await screen.findByRole("dialog", { name: "Nuovo dispositivo" });

        // Nome e tipo sono obbligatori; il numero di serie no.
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));
        expect(await within(dialog).findByText("Il nome del dispositivo non può essere vuoto")).toBeInTheDocument();
        expect(within(dialog).getByText("Seleziona il tipo di dispositivo")).toBeInTheDocument();
        expect(within(dialog).queryByText("Il numero di serie è obbligatorio")).not.toBeInTheDocument();
        expect(api.createCustomerDevice).not.toHaveBeenCalled();

        await userEvent.type(within(dialog).getByLabelText(/^Nome/), "Firewall sede");
        await userEvent.click(within(dialog).getByRole("combobox", { name: /^Tipo/ }));
        await userEvent.click(await screen.findByRole("option", { name: "Firewall" }));
        await userEvent.type(within(dialog).getByLabelText(/^Numero di serie/), " FW-77 ");
        const loads = api.listCustomerDevices.mock.calls.length;
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.createCustomerDevice).toHaveBeenCalledWith({
                type: "firewall",
                name: "Firewall sede",
                serialNumber: "FW-77",
                model: null,
                installDate: null,
                note: null,
                customerId: 3,
            });
        });
        await waitFor(() => expect(api.listCustomerDevices.mock.calls.length).toBeGreaterThan(loads));
    });

    it("modifica un dispositivo dal pulsante di riga o con doppio click, senza poter cambiare il cliente", async () => {
        api.updateCustomerDevice.mockResolvedValue({ id: 5 });
        await renderPage("/clients/3/devices", "/clients/:id/devices");

        const panel = screen.getByRole("tabpanel");
        await userEvent.click(
            (await within(panel).findAllByRole("button", { name: "Modifica dispositivo Server NAS" }))[0]
        );
        const dialog = await screen.findByRole("dialog", { name: "Modifica dispositivo" });
        expect(within(dialog).getByLabelText(/^Numero di serie/)).toHaveValue("SN-1");
        expect(within(dialog).getByLabelText(/^Marca e modello/)).toHaveValue("Synology DS220");
        await userEvent.clear(within(dialog).getByLabelText(/^Note/));
        await userEvent.click(within(dialog).getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateCustomerDevice).toHaveBeenCalledWith(5, {
                type: "server",
                name: "Server NAS",
                serialNumber: "SN-1",
                model: "Synology DS220",
                installDate: null,
                note: null,
            });
        });
    });

    it("elimina un dispositivo solo dopo aver digitato ELIMINA, e un rifiuto del server lo mostra", async () => {
        api.deleteCustomerDevice.mockRejectedValue({
            isAxiosError: true,
            response: {
                data: { message: "Impossibile eliminare il dispositivo: è ancora collegato a uno o più contratti." },
            },
        });
        await renderPage("/clients/3/devices", "/clients/:id/devices");

        const panel = screen.getByRole("tabpanel");
        await userEvent.click(
            (await within(panel).findAllByRole("button", { name: "Elimina dispositivo Server NAS" }))[0]
        );
        const dialog = await screen.findByRole("dialog", { name: "Elimina dispositivo" });
        expect(within(dialog).getByRole("button", { name: "Elimina" })).toBeDisabled();
        await userEvent.type(within(dialog).getByRole("textbox"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() => expect(api.deleteCustomerDevice).toHaveBeenCalledWith(5));
        await waitFor(() => expect(toastError).toHaveBeenCalled());
    });

    it("elimina il cliente e torna all'elenco", async () => {
        api.deleteCustomer.mockResolvedValue({});
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(screen.getByRole("button", { name: "Elimina cliente" }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent("Mario Rossi");
        await userEvent.type(within(dialog).getByRole("textbox"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() => {
            expect(navigate).toHaveBeenCalledWith("/clients", { replace: true });
        });
        expect(api.deleteCustomer).toHaveBeenCalledWith(3);
    });

    it("filtra gli interventi per stato sul server", async () => {
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra gli interventi per stato" }));
        await userEvent.click(await screen.findByRole("option", { name: "Pagato" }));

        await waitFor(() => {
            expect(api.listInterventions).toHaveBeenLastCalledWith(expect.objectContaining({ status: "paid" }));
        });
    });

    it("elenca i contratti del cliente nella terza tab, con filtro per stato", async () => {
        await renderPage("/clients/3/contracts", "/clients/:id/contracts");

        expect(screen.getByRole("tab", { name: /^Contratti/ })).toHaveAttribute("aria-selected", "true");
        expect(api.listContracts).toHaveBeenCalledWith(expect.objectContaining({ customerId: 3, status: "all" }));
        // Tabella e schede mobili mostrano la stessa riga: basta che ci sia.
        expect((await screen.findAllByText("Server NAS – Server – S/N SN-1")).length).toBeGreaterThan(0);
        const contractRow = screen
            .getAllByRole("row")
            .find((row) => within(row).queryByText("Server NAS – Server – S/N SN-1") !== null);
        fireEvent.keyDown(contractRow as HTMLElement, { key: "Enter" });
        expect(navigate).toHaveBeenCalledWith("/contracts/21");
        // La colonna del cliente non c'è: nella sua scheda sarebbe sempre lo stesso nome.
        expect(screen.queryByRole("columnheader", { name: "Cliente" })).not.toBeInTheDocument();
        // L'intestazione stampa il resoconto dei contratti del cliente, subito e senza dialogo.
        await userEvent.click(screen.getByRole("button", { name: "Stampa i contratti del cliente" }));
        expect(openPrintWindow).toHaveBeenCalledWith("/api/customers/3/contracts/print");
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

        // Il pulsante di riga stampa il PDF di quel contratto.
        await userEvent.click(screen.getAllByRole("button", { name: "Stampa contratto 21" })[0]);
        expect(openPrintWindow).toHaveBeenCalledWith("/api/contracts/21/print");

        // Le altre azioni di riga ci sono, e l'eliminazione ricarica la scheda.
        expect(screen.getAllByRole("button", { name: "Modifica contratto 21" }).length).toBeGreaterThan(0);
        api.deleteContract.mockResolvedValue(undefined);
        const customerLoads = api.getCustomer.mock.calls.length;
        await userEvent.click(screen.getAllByRole("button", { name: "Elimina contratto 21" })[0]);
        const deleteDialog = await screen.findByRole("dialog", { name: "Elimina contratto" });
        await userEvent.type(within(deleteDialog).getByRole("textbox"), "ELIMINA");
        await userEvent.click(within(deleteDialog).getByRole("button", { name: "Elimina" }));
        await waitFor(() => expect(api.deleteContract).toHaveBeenCalledWith(21));
        await waitFor(() => expect(api.getCustomer.mock.calls.length).toBeGreaterThan(customerLoads));

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra i contratti per stato" }));
        await userEvent.click(await screen.findByRole("option", { name: "Scaduto" }));

        await waitFor(() => {
            expect(api.listContracts).toHaveBeenLastCalledWith(expect.objectContaining({ status: "expired" }));
        });
    });

    it("crea un contratto dal menu Nuovo, partendo dal cliente della scheda", async () => {
        await renderPage("/clients/3", "/clients/:id");

        await userEvent.click(
            screen.getByRole("button", { name: "Nuovo intervento, intervento in laboratorio, contratto o dispositivo" })
        );
        await userEvent.click(await screen.findByRole("menuitem", { name: "Nuovo contratto" }));

        expect(await screen.findByRole("dialog", { name: "Nuovo contratto" })).toBeInTheDocument();
        expect(screen.getByLabelText(/^Cliente/)).toHaveValue("Mario Rossi - 333");
    });

    it("apre l'intervento dalla riga", async () => {
        await renderPage("/clients/3", "/clients/:id");

        const table = within(screen.getByRole("tabpanel")).getByRole("table");
        await within(table).findByText("Intervento in laboratorio");
        expect(within(table).queryByRole("link", { name: /^Apri / })).not.toBeInTheDocument();
        fireEvent.keyDown(within(table).getAllByRole("row")[1], { key: "Enter" });
        expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/interventions\/\d+$/));
    });

    it("mostra 'non trovato' con un id non valido", async () => {
        renderWithProviders(<CustomerPage />, { route: "/clients/0", path: "/clients/:id" });

        expect(await screen.findByRole("heading", { name: "Cliente non trovato" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Vai ai clienti" })).toHaveAttribute("href", "/clients");
        expect(toastError).not.toHaveBeenCalled();
        expect(api.getCustomer).not.toHaveBeenCalled();
    });
});
