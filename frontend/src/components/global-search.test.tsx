import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AxiosError } from "axios";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    listCustomers: vi.fn(),
    listInterventions: vi.fn(),
    listContracts: vi.fn(),
    getIntervention: vi.fn(),
    getContract: vi.fn(),
    listCustomerDevices: vi.fn(),
    listProviders: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return { ...errors, ...api };
});

const toastError = vi.fn();

const searchCustomerFiles = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api/customerFiles", () => ({ searchCustomerFiles }));

vi.mock("sonner", () => ({ toast: { error: (...args: unknown[]) => toastError(...args) } }));

import GlobalSearch from "./global-search";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { parseGlobalQuery } from "@/lib/globalSearchQuery";
import { currentLocation } from "@/test/currentLocation";
import { LocationProbe } from "@/test/locationProbe";
import { renderWithProviders } from "@/test/render";

const page = <T,>(items: T[]) => ({ items, totalItems: items.length, page: 1, pageSize: 5, totalPages: 1 });

const timestamps = { createdAt: "2026-09-01T10:00:00.000Z", updatedAt: null };

const customer = {
    id: 3,
    firstName: "Mario",
    lastName: "Rossi",
    phoneNumber: "333 1234567",
    phoneNumberSecondary: null,
    email: null,
    city: null,
    ...timestamps,
};

const intervention = {
    id: 9,
    customer: "Mario Rossi",
    type: "customer_site",
    status: "scheduled",
    interventionDate: "2026-09-20",
};

const contract = {
    id: 21,
    type: "rental",
    effectiveStatus: "expired",
    devices: [{ id: 5, type: "server", name: "Portatile", serialNumber: "SN-1", model: null }],
    customerName: "Mario Rossi",
};

const customerDevice = {
    id: 14,
    type: "printer",
    name: "Stampante ufficio",
    serialNumber: "SN-77",
    model: "Brother HL",
    installDate: null,
    note: null,
    customerId: 3,
    customerName: "Mario Rossi",
    ...timestamps,
};

const provider = {
    id: 6,
    providerName: "Rossi Forniture",
    firstName: null,
    lastName: null,
    email: "info@example.com",
    phoneNumber: "02 555 0101",
    logoDataUrl: null,
    ...timestamps,
};

const interventionDetail = { ...intervention, customerName: "Mario Rossi" };

const notFound = () => new AxiosError("Not found", "ERR_BAD_REQUEST", undefined, undefined, { status: 404 } as never);

const renderSearch = () =>
    renderWithProviders(
        <>
            <GlobalSearch />
            <LocationProbe />
        </>,
        { route: "/dashboard" }
    );

const dialog = () => screen.getByRole("dialog", { name: "Ricerca" });
const input = () => within(dialog()).getByRole("combobox");

beforeEach(() => {
    vi.clearAllMocks();
    api.listCustomers.mockResolvedValue(page([customer]));
    api.listInterventions.mockResolvedValue(page([intervention]));
    api.listContracts.mockResolvedValue(page([contract]));
    api.getIntervention.mockResolvedValue(interventionDetail);
    api.getContract.mockResolvedValue(contract);
    // Vuoti di serie: i gruppi nuovi non devono cambiare quello che provano gli altri test.
    api.listCustomerDevices.mockResolvedValue(page([]));
    api.listProviders.mockResolvedValue(page([]));
    searchCustomerFiles.mockResolvedValue([]);
});

describe("GlobalSearch", () => {
    it("si apre dal pulsante e con Ctrl+K, e mostra le pagine prima di scrivere", async () => {
        renderSearch();

        await userEvent.keyboard("{Control>}k{/Control}");
        expect(dialog()).toBeInTheDocument();
        expect(within(dialog()).getByRole("option", { name: /Tecnici esterni/ })).toBeInTheDocument();
        // Senza testo non si chiede niente al server.
        expect(api.listInterventions).not.toHaveBeenCalled();

        await userEvent.keyboard("{Escape}");
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });

        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );
        expect(dialog()).toBeInTheDocument();
    });

    it("cerca in clienti e interventi insieme, e apre il risultato scelto", async () => {
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "rossi");

        const interventionOption = await within(dialog()).findByRole("option", { name: /#9.*Mario Rossi.*Aperto/ });
        expect(within(dialog()).getByRole("option", { name: /Mario Rossi.*333 1234567/ })).toBeInTheDocument();
        // Nessun intervento escluso: la ricerca guarda anche quelli chiusi.
        expect(api.listInterventions).toHaveBeenCalledWith(
            expect.objectContaining({ search: "rossi", status: "all", pageSize: 5 })
        );

        await userEvent.click(interventionOption);

        expect(currentLocation().pathname).toBe("/interventions/9");
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
    });

    it("un numero senza cancelletto cerca ovunque, clienti compresi, e porta alla lista", async () => {
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "12");

        await within(dialog()).findByRole("option", { name: /#9/ });
        expect(api.listCustomers).toHaveBeenCalledWith(expect.objectContaining({ search: "12" }));
        expect(api.listInterventions).toHaveBeenCalledWith(expect.objectContaining({ search: "12" }));
        expect(api.getIntervention).not.toHaveBeenCalled();

        await userEvent.click(within(dialog()).getByRole("option", { name: "Vedi tutti gli interventi trovati" }));

        expect(currentLocation()).toEqual({ pathname: "/interventions", params: { q: "12" } });
    });

    it("mostra i contratti con cliente, dispositivo, tipo e stato, e apre quello scelto", async () => {
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "portatile");

        const option = await within(dialog()).findByRole("option", {
            name: /#21.*Mario Rossi.*Portatile.*Noleggio.*Scaduto/,
        });
        expect(within(dialog()).getByText("Contratti")).toBeInTheDocument();
        expect(api.listContracts).toHaveBeenCalledWith(
            expect.objectContaining({ search: "portatile", page: 1, pageSize: 5 })
        );

        await userEvent.click(option);

        expect(currentLocation().pathname).toBe("/contracts/21");
    });

    it("con un numero di una cifra cerca anche nei contratti, e porta alla loro lista", async () => {
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "2");

        await within(dialog()).findByRole("option", { name: /#21/ });
        expect(api.listContracts).toHaveBeenCalledWith(expect.objectContaining({ search: "2" }));

        await userEvent.click(within(dialog()).getByRole("option", { name: "Vedi tutti i contratti trovati" }));

        expect(currentLocation()).toEqual({ pathname: "/contracts", params: { q: "2" } });
    });

    it("con un dialogo aperto Ctrl+K non fa niente: il modulo in compilazione non si perde", async () => {
        renderWithProviders(
            <>
                <GlobalSearch />
                <Dialog open>
                    <DialogContent aria-describedby={undefined}>
                        <DialogTitle>Nuovo intervento</DialogTitle>
                    </DialogContent>
                </Dialog>
            </>,
            { route: "/dashboard" }
        );

        await userEvent.keyboard("{Control>}k{/Control}");

        expect(screen.getAllByRole("dialog")).toHaveLength(1);
        expect(screen.getByRole("dialog", { name: "Nuovo intervento" })).toBeInTheDocument();
    });

    it("Ctrl+K una seconda volta chiude la ricerca", async () => {
        renderSearch();

        await userEvent.keyboard("{Control>}k{/Control}");
        expect(dialog()).toBeInTheDocument();
        await userEvent.keyboard("{Control>}k{/Control}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });

    describe("con il cancelletto", () => {
        const openAndType = async (text: string) => {
            renderSearch();
            await userEvent.click(
                screen.getByRole("button", {
                    name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
                })
            );
            await userEvent.type(input(), text);
        };

        it("#123 cerca il record con quel numero e basta, senza clienti, liste, 'Vedi tutti' né pagine", async () => {
            await openAndType("#123");

            await within(dialog()).findByRole("option", { name: /#9.*Mario Rossi.*Aperto/ });
            expect(api.getIntervention).toHaveBeenCalledWith(123, expect.any(AbortSignal));
            expect(api.getContract).toHaveBeenCalledWith(123, expect.any(AbortSignal));
            expect(within(dialog()).getByRole("option", { name: /#21.*Portatile.*Noleggio/ })).toBeInTheDocument();
            expect(api.listCustomers).not.toHaveBeenCalled();
            expect(api.listInterventions).not.toHaveBeenCalled();
            expect(api.listContracts).not.toHaveBeenCalled();
            expect(api.listCustomerDevices).not.toHaveBeenCalled();
            expect(api.listProviders).not.toHaveBeenCalled();
            expect(searchCustomerFiles).not.toHaveBeenCalled();
            expect(within(dialog()).queryByRole("option", { name: /Vedi tutti/ })).not.toBeInTheDocument();
            expect(within(dialog()).queryByRole("option", { name: /Dashboard/ })).not.toBeInTheDocument();
            expect(within(dialog()).queryByText("Clienti")).not.toBeInTheDocument();

            await userEvent.click(within(dialog()).getByRole("option", { name: /#9/ }));

            expect(currentLocation().pathname).toBe("/interventions/9");
        });

        it("mostra lo stato vero dell'intervento, non sempre «Aperto»", async () => {
            api.getIntervention.mockResolvedValue({ ...interventionDetail, settlement: "invoiced" });
            await openAndType("#9");

            await within(dialog()).findByRole("option", { name: /#9.*Mario Rossi.*Fatturato/ });
        });

        it("un 404 lascia vuoto quel gruppo senza errori, e gli altri restano", async () => {
            api.getIntervention.mockRejectedValue(notFound());
            await openAndType("#123");

            await within(dialog()).findByRole("option", { name: /#21/ });
            expect(within(dialog()).queryByText("Interventi")).not.toBeInTheDocument();
            expect(within(dialog()).getByText("Contratti")).toBeInTheDocument();
            expect(toastError).not.toHaveBeenCalled();
        });

        it("un errore diverso da 404 nasconde solo quel gruppo", async () => {
            api.getContract.mockRejectedValue(new Error("Timeout"));
            await openAndType("#123");

            await within(dialog()).findByRole("option", { name: /#9/ });
            expect(within(dialog()).getByText("Interventi")).toBeInTheDocument();
            expect(within(dialog()).queryByText("Contratti")).not.toBeInTheDocument();
            expect(toastError).not.toHaveBeenCalled();
        });

        it("se nessun record ha quel numero dice che non c'è niente", async () => {
            api.getIntervention.mockRejectedValue(notFound());
            api.getContract.mockRejectedValue(notFound());
            await openAndType("#123");

            expect(await within(dialog()).findByText('Nessun risultato per "#123".')).toBeInTheDocument();
            expect(toastError).not.toHaveBeenCalled();
        });

        it("un numero che non può essere un id non chiede niente al server", async () => {
            await openAndType("#99999999999");

            expect(await within(dialog()).findByText('Nessun risultato per "#99999999999".')).toBeInTheDocument();
            expect(api.getIntervention).not.toHaveBeenCalled();
            expect(api.getContract).not.toHaveBeenCalled();
        });

        it("#server cerca il testo solo in interventi e contratti, con 'Vedi tutti'", async () => {
            await openAndType("#server");

            await within(dialog()).findByRole("option", { name: /#9/ });
            expect(api.listInterventions).toHaveBeenCalledWith(expect.objectContaining({ search: "server" }));
            expect(api.listContracts).toHaveBeenCalledWith(expect.objectContaining({ search: "server" }));
            expect(api.listCustomers).not.toHaveBeenCalled();
            expect(api.listCustomerDevices).not.toHaveBeenCalled();
            expect(api.listProviders).not.toHaveBeenCalled();
            expect(api.getIntervention).not.toHaveBeenCalled();

            await userEvent.click(within(dialog()).getByRole("option", { name: "Vedi tutti i contratti trovati" }));

            expect(currentLocation()).toEqual({ pathname: "/contracts", params: { q: "server" } });
        });

        it("il solo # non cerca e non mostra le pagine", async () => {
            await openAndType("#");

            await new Promise((resolve) => setTimeout(resolve, 350));
            expect(api.getIntervention).not.toHaveBeenCalled();
            expect(api.listInterventions).not.toHaveBeenCalled();
            expect(within(dialog()).queryByRole("option", { name: /Dashboard/ })).not.toBeInTheDocument();
        });
    });

    it("suggerisce il # prima di scrivere", async () => {
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        expect(within(dialog()).getByText(/Digita # e un numero/)).toBeInTheDocument();
    });

    it("con una lettera sola non cerca, e filtra solo le pagine", async () => {
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "d");

        expect(within(dialog()).getByRole("option", { name: /Dashboard/ })).toBeInTheDocument();
        expect(within(dialog()).getByRole("option", { name: /Dispositivi/ })).toBeInTheDocument();
        expect(within(dialog()).queryByRole("option", { name: /Clienti/ })).not.toBeInTheDocument();
        await new Promise((resolve) => setTimeout(resolve, 350));
        expect(api.listCustomers).not.toHaveBeenCalled();
    });

    it("trova i file per nome con cliente e cartella, e apre il tab File già nella cartella", async () => {
        searchCustomerFiles.mockResolvedValue([
            {
                id: 7,
                fileName: "Fattura 12.pdf",
                customerId: 3,
                customerName: "Mario Rossi",
                folderId: 9,
                folderName: "Preventivi",
                uploadedAt: "2026-12-22T10:00:00.000Z",
            },
        ]);
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "fattura");

        const option = await within(dialog()).findByRole("option", {
            name: /Fattura 12\.pdf.*Mario Rossi · Preventivi/,
        });
        expect(searchCustomerFiles).toHaveBeenCalledWith(expect.objectContaining({ search: "fattura", pageSize: 5 }));
        // La pagina dei file non c'è: niente "Vedi tutti" per questo gruppo.
        expect(within(dialog()).queryByRole("option", { name: /Vedi tutti i file/ })).not.toBeInTheDocument();

        await userEvent.click(option);
        expect(currentLocation()).toEqual({ pathname: "/clients/3/files", params: { cartella: "9" } });
    });

    it("mostra i dispositivi con cliente, categoria, modello e seriale, e apre la scheda del cliente", async () => {
        api.listCustomerDevices.mockResolvedValue(page([customerDevice]));
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "stampante");

        const option = await within(dialog()).findByRole("option", {
            name: /Stampante ufficio · Mario Rossi.*Brother HL.*S\/N SN-77/,
        });
        expect(api.listCustomerDevices).toHaveBeenCalledWith(
            expect.objectContaining({ search: "stampante", page: 1, pageSize: 5 })
        );

        await userEvent.click(within(dialog()).getByRole("option", { name: "Vedi tutti i dispositivi trovati" }));
        expect(currentLocation()).toEqual({ pathname: "/customer-devices", params: { q: "stampante" } });

        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );
        await userEvent.type(input(), "stampante");
        await userEvent.click(await within(dialog()).findByRole("option", { name: option.textContent ?? "" }));

        expect(currentLocation().pathname).toBe("/clients/3");
    });

    it("mostra i fornitori con il telefono, e apre quello scelto", async () => {
        api.listProviders.mockResolvedValue(page([provider]));
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "forniture");

        const option = await within(dialog()).findByRole("option", { name: /Rossi Forniture.*02 555 0101/ });
        expect(within(dialog()).getByRole("option", { name: "Vedi tutti i fornitori trovati" })).toBeInTheDocument();

        await userEvent.click(option);

        expect(currentLocation().pathname).toBe("/providers/6");
    });

    it("non mostra il gruppo dei contratti se la ricerca non ne trova", async () => {
        api.listContracts.mockResolvedValue(page([]));
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "rossi");

        await within(dialog()).findByRole("option", { name: /#9/ });
        expect(within(dialog()).queryByText("Contratti")).not.toBeInTheDocument();
        expect(within(dialog()).queryByRole("option", { name: /Vedi tutti i contratti/ })).not.toBeInTheDocument();
    });

    it("dice quando non trova niente", async () => {
        api.listCustomers.mockResolvedValue(page([]));
        api.listInterventions.mockResolvedValue(page([]));
        api.listContracts.mockResolvedValue(page([]));
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "zzzz");

        expect(await within(dialog()).findByText('Nessun risultato per "zzzz".')).toBeInTheDocument();
    });

    /** Un gruppo che fallisce non svuota gli altri; l'avviso arriva solo se non risponde nessuno. */
    it("mostra quello che arriva se un gruppo fallisce, e avvisa solo se falliscono tutti", async () => {
        api.listCustomers.mockRejectedValue(new Error("Timeout"));
        api.listContracts.mockRejectedValue(new Error("Timeout"));
        renderSearch();
        await userEvent.click(
            screen.getByRole("button", {
                name: "Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine",
            })
        );

        await userEvent.type(input(), "rossi");

        expect(await within(dialog()).findByRole("option", { name: /#9/ })).toBeInTheDocument();
        expect(toastError).not.toHaveBeenCalled();

        api.listInterventions.mockRejectedValue(new Error("Timeout"));
        api.listCustomerDevices.mockRejectedValue(new Error("Timeout"));
        api.listProviders.mockRejectedValue(new Error("Timeout"));
        searchCustomerFiles.mockRejectedValue(new Error("Timeout"));
        await userEvent.type(input(), "x");

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Timeout");
        });
    });
});

describe("parseGlobalQuery", () => {
    it("senza # cerca ovunque, anche con un numero", () => {
        expect(parseGlobalQuery(" rossi ")).toEqual({ scope: "all", text: "rossi", exact: false, exactId: null });
        expect(parseGlobalQuery("123")).toEqual({ scope: "all", text: "123", exact: false, exactId: null });
    });

    it("# e solo cifre è il numero esatto, spazi compresi", () => {
        expect(parseGlobalQuery("#123")).toEqual({ scope: "numbered", text: "123", exact: true, exactId: 123 });
        expect(parseGlobalQuery("# 12")).toEqual({ scope: "numbered", text: "12", exact: true, exactId: 12 });
    });

    it("# e altro testo cerca il testo senza il #", () => {
        expect(parseGlobalQuery("#server")).toEqual({ scope: "numbered", text: "server", exact: false, exactId: null });
        expect(parseGlobalQuery("##5")).toEqual({ scope: "numbered", text: "#5", exact: false, exactId: null });
    });

    it("il solo # non ha testo", () => {
        expect(parseGlobalQuery("#")).toEqual({ scope: "numbered", text: "", exact: false, exactId: null });
    });

    it("#0 e un numero oltre i 32 bit sono esatti ma senza id possibile", () => {
        expect(parseGlobalQuery("#0")).toEqual({ scope: "numbered", text: "0", exact: true, exactId: null });
        expect(parseGlobalQuery("#2147483647").exactId).toBe(2147483647);
        expect(parseGlobalQuery("#2147483648")).toMatchObject({ exact: true, exactId: null });
        expect(parseGlobalQuery("#99999999999999999999")).toMatchObject({ exact: true, exactId: null });
    });
});
