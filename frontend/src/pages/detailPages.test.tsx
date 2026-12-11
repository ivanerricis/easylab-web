import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

// `vi.hoisted`: il mock qui sotto viene sollevato in cima al file e legge l'oggetto subito,
// non dentro una funzione chiamata più tardi.
const api = vi.hoisted(() => ({
    getIntervention: vi.fn(),
    getCustomer: vi.fn(),
    listDevices: vi.fn(),
    listIssues: vi.fn(),
    listCollaborators: vi.fn(),
    listTechnicians: vi.fn(),
    updateIntervention: vi.fn(),
    deleteIntervention: vi.fn(),
    sendInterventionEmail: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    const forwarded = Object.fromEntries(
        Object.keys(api).map((name) => [
            name,
            (...args: unknown[]) => (api[name as keyof typeof api] as (...a: unknown[]) => unknown)(...args),
        ])
    );
    return {
        ...errors,
        ...forwarded,
        getInterventionPrintUrl: (id: number) => `/api/interventions/${id}/print`,
    };
});

const openPrintWindow = vi.fn();

vi.mock("@/lib/utils", async () => {
    const actual = await vi.importActual<typeof import("@/lib/utils")>("@/lib/utils");
    return { ...actual, openPrintWindow: (...args: unknown[]) => openPrintWindow(...args) };
});

const toastError = vi.fn();
const toastSuccess = vi.fn();

vi.mock("sonner", () => ({
    toast: {
        error: (...args: unknown[]) => toastError(...args),
        success: (...args: unknown[]) => toastSuccess(...args),
    },
}));

const confirmDelete = async () => {
    const dialog = await screen.findByRole("dialog");
    await userEvent.type(within(dialog).getByRole("textbox"), "ELIMINA");
    await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));
};

let editValues: unknown;

/**
 * Quante volte il dialogo di modifica dell'intervento è stato montato: il `reload()` dopo "Salva"
 * lo smontava (la pagina passava al caricamento a tutta pagina) e lo rimontava da capo.
 */
const editDialogMounts = vi.hoisted(() => ({ count: 0 }));

vi.mock("@/components/dialogs/edit/editInterventionDialog", async () => {
    const { useEffect } = await vi.importActual<typeof import("react")>("react");
    const MockEditInterventionDialog = ({
        open,
        onSubmit,
    }: {
        open: boolean;
        onSubmit: (v: unknown) => Promise<void>;
    }) => {
        useEffect(() => {
            editDialogMounts.count += 1;
        }, []);
        return open ? <button onClick={() => void onSubmit(editValues)}>Invia modifica</button> : null;
    };
    return { default: MockEditInterventionDialog };
});

import InterventionPage from "./interventions/InterventionPage";
import { renderWithProviders } from "@/test/render";

/** Come arriva da axios una risposta 404: `getApiErrorStatus` guarda solo questi campi. */
const notFoundError = () =>
    Object.assign(new Error("Request failed with status code 404"), {
        isAxiosError: true,
        response: { status: 404, data: { message: "Not found" } },
    });

const timestamps = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null };

/** Il valore di una voce `DetailItem`: l'etichetta è un `dt`, il valore il `dd` dopo. */
const detailValue = (label: string) => {
    const labelElement = screen.getAllByText(label).find((element) => element.tagName === "DT");
    return labelElement?.nextElementSibling?.textContent;
};

beforeEach(() => {
    vi.clearAllMocks();
    editDialogMounts.count = 0;
    document.title = "EasyLab";
    api.getCustomer.mockResolvedValue({
        id: 30,
        firstName: "Mario",
        lastName: "Rossi",
        phoneNumber: null,
        phoneNumberSecondary: "06 123456",
        ...timestamps,
    });
    api.listDevices.mockResolvedValue([{ id: 10, name: "Notebook", ...timestamps }]);
    api.listIssues.mockResolvedValue([{ id: 21, description: "Altro", ...timestamps }]);
    api.listCollaborators.mockResolvedValue([{ id: 40, firstName: "Luca", lastName: "Bianchi", ...timestamps }]);
    api.listTechnicians.mockResolvedValue([{ id: 50, firstName: "Paolo", lastName: null, ...timestamps }]);
    api.updateIntervention.mockResolvedValue({});
});

describe("InterventionPage", () => {
    const intervention = {
        id: 9,
        type: "remote",
        description: null,
        problem: "VPN non si collega",
        note: "Chiamare dopo le 15",
        status: "scheduled",
        settlement: "to_invoice",
        paymentMethod: "non_paid",
        invoiceNumber: null,
        invoiceDate: null,
        interventionDate: "2026-09-10",
        startTime: "09:00:00",
        endTime: null,
        customerId: 30,
        collaboratorId: 99,
        created_at: "2026-09-01T00:00:00.000Z",
        updated_at: null,
        customerName: "Mario Rossi",
        customerPhone: "06 123456",
        collaboratorName: null,
    };

    const renderPage = async () => {
        renderWithProviders(<InterventionPage />, { route: "/interventions/9", path: "/interventions/:id" });
        await screen.findByRole("heading", { level: 1 });
    };

    beforeEach(() => {
        api.getIntervention.mockResolvedValue(intervention);
    });

    it("mostra l'intervento con problema e nota", async () => {
        await renderPage();

        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Mario Rossi");
        expect(
            within(screen.getByRole("heading", { level: 1 })).getByRole("link", { name: "Mario Rossi" })
        ).toHaveAttribute("href", "/clients/30");
        expect(detailValue("Problema")).toBe("VPN non si collega");
        expect(detailValue("Note")).toBe("Chiamare dopo le 15");
        // Lo stesso nome del campo nel modulo, non un generico "Descrizione".
        expect(detailValue("Assistenza effettuata")).toBe("-");
        // Senza nome del collaboratore la pagina lo dice, invece di restare vuota.
        expect(detailValue("Collaboratore")).toBe("Collaboratore sconosciuto");
        expect(api.listCollaborators).not.toHaveBeenCalled();
        expect(screen.getAllByText("Da fatturare").length).toBeGreaterThan(0);
        expect(screen.getByText("Intervento da remoto")).toBeInTheDocument();
        // Da fatturare senza incasso: "Con la fattura", niente prezzo né numero di fattura.
        expect(detailValue("Pagamento")).toBe("Con la fattura");
        expect(screen.queryByText("Prezzo")).not.toBeInTheDocument();
        expect(screen.queryByText("Fattura")).not.toBeInTheDocument();
    });

    it("non mostra il problema per una consegna", async () => {
        api.getIntervention.mockResolvedValue({ ...intervention, type: "material_delivery", problem: null });
        await renderPage();

        expect(screen.queryByText("Problema")).not.toBeInTheDocument();
    });

    it("mostra gli orari per l'assistenza ", async () => {
        await renderPage();
        expect(screen.getByText("Ora inizio")).toBeInTheDocument();
        expect(screen.getByText("Ora fine")).toBeInTheDocument();
    });

    it("non mostra gli orari per una consegna", async () => {
        api.getIntervention.mockResolvedValue({ ...intervention, type: "material_delivery", problem: null });
        await renderPage();

        expect(screen.queryByText("Ora inizio")).not.toBeInTheDocument();
        expect(screen.queryByText("Ora fine")).not.toBeInTheDocument();
    });

    it("salva la modifica con la nota e ricarica", async () => {
        editValues = {
            interventionId: 9,
            type: "remote",
            settlement: "not_due",
            paymentMethod: "non_paid",
            price: null,
            invoiceNumber: null,
            invoiceDate: null,
            description: "Riconfigurato il client",
            problem: "VPN non si collega",
            note: "Tutto a posto",
            collaboratorId: 40,
            interventionDate: "2026-09-10",
            startTime: "09:00",
            endTime: "09:40",
        };
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Modifica intervento" }));
        await userEvent.click(screen.getByRole("button", { name: "Invia modifica" }));

        await waitFor(() => {
            expect(api.updateIntervention).toHaveBeenCalledWith(
                9,
                expect.objectContaining({ note: "Tutto a posto", settlement: "not_due" })
            );
        });
        await waitFor(() => {
            expect(api.getIntervention).toHaveBeenCalledTimes(2);
        });
    });

    it("stampa l'intervento", async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Stampa intervento" }));

        expect(openPrintWindow).toHaveBeenCalledWith("/api/interventions/9/print");
    });

    it("invia l'email dalla scheda dopo la conferma e mostra l'esito del server", async () => {
        api.sendInterventionEmail.mockResolvedValue({ message: "Email inviata a mario@example.com" });
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Invia email intervento" }));
        const dialog = await screen.findByRole("dialog");
        await userEvent.click(within(dialog).getByRole("button", { name: "Invia" }));

        await waitFor(() => {
            expect(toastSuccess).toHaveBeenCalledWith("Email inviata a mario@example.com");
        });
        expect(api.sendInterventionEmail).toHaveBeenCalledWith(9);
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
    });

    it("elimina l'intervento e torna all'elenco", async () => {
        api.deleteIntervention.mockResolvedValue({});
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Elimina intervento" }));
        await confirmDelete();

        await waitFor(() => {
            expect(navigate).toHaveBeenCalledWith("/interventions", { replace: true });
        });
        expect(api.deleteIntervention).toHaveBeenCalledWith(9);
    });
});

describe("InterventionPage: scheda mancante", () => {
    /**
     * Un indirizzo con un id impossibile resta dov'è e dice che cosa è successo: prima
     * riportava all'elenco con un avviso che spariva da solo.
     */
    it("mostra 'non trovato' con un id non valido, senza chiedere niente al server", async () => {
        renderWithProviders(<InterventionPage />, { route: "/interventions/abc", path: "/interventions/:id" });

        expect(await screen.findByRole("heading", { name: "Intervento non trovato" })).toBeInTheDocument();
        expect(navigate).not.toHaveBeenCalled();
        expect(toastError).not.toHaveBeenCalled();
        expect(api.getIntervention).not.toHaveBeenCalled();
    });

    it("mostra 'non trovato' se il server risponde 404", async () => {
        api.getIntervention.mockRejectedValue(notFoundError());
        renderWithProviders(<InterventionPage />, { route: "/interventions/999", path: "/interventions/:id" });

        expect(await screen.findByRole("heading", { name: "Intervento non trovato" })).toBeInTheDocument();
        expect(navigate).not.toHaveBeenCalled();
        expect(toastError).not.toHaveBeenCalled();
    });
});

describe("InterventionPage in laboratorio", () => {
    // I nomi arrivano con l'intervento (`GET /interventions/:id`), non dai cataloghi.
    const lab = {
        id: 5,
        type: "lab",
        description: null,
        problem: "Non carica",
        note: "Graffio sul coperchio",
        status: "completed",
        settlement: "invoiced",
        paymentMethod: "card",
        invoiceNumber: "12",
        invoiceDate: "2026-12-03",
        interventionDate: "2026-09-01",
        startTime: null,
        endTime: null,
        customerId: 30,
        collaboratorId: 40,
        contractId: null,
        deviceId: 10,
        device: "Notebook",
        issueId: 21,
        issue: "Altro",
        password: "0000",
        dataBackup: true,
        charger: false,
        alerted: true,
        pickedUp: true,
        technicianId: 50,
        technicianName: "Paolo",
        technicianPrice: 25,
        price: 80,
        totalPrice: 105,
        created_at: "2026-09-01T10:00:00.000Z",
        updated_at: null,
        customerName: "Mario Rossi",
        customerPhone: "06 123456",
        collaboratorName: "Luca Bianchi",
    };

    const renderPage = async () => {
        renderWithProviders(<InterventionPage />, { route: "/interventions/5", path: "/interventions/:id" });
        await screen.findByRole("heading", { level: 1 });
    };

    beforeEach(() => {
        api.getIntervention.mockResolvedValue(lab);
    });

    it("mostra l'intervento con i nomi che arrivano insieme a lui, senza scaricare i cataloghi", async () => {
        await renderPage();

        expect(api.getIntervention).toHaveBeenCalledTimes(1);
        for (const catalog of [api.listDevices, api.listIssues, api.listCollaborators, api.listTechnicians]) {
            expect(catalog).not.toHaveBeenCalled();
        }
        expect(api.getCustomer).not.toHaveBeenCalled();

        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Mario Rossi");
        expect(document.title).toBe("Intervento #5 - Mario Rossi · EasyLab");
        expect(detailValue("Telefono")).toBe("06 123456");
        expect(detailValue("Dispositivo")).toBe("Notebook");
        expect(detailValue("Difetto catalogo")).toBe("Altro");
        expect(detailValue("Collaboratore")).toBe("Luca Bianchi");
        expect(detailValue("Problema riscontrato")).toBe("Non carica");
        expect(detailValue("Password")).toBe("0000");
        expect(detailValue("Avvisato")).toBe("Sì");
        expect(detailValue("Ritirato")).toBe("Sì");
        expect(detailValue("Fattura")).toBe("N. 12 del 03/12/2026");
        expect(detailValue("Alimentatore")).toBe("No");
        expect(detailValue("Backup dati")).toBe("Sì");
        expect(screen.getByText("Paolo")).toBeInTheDocument();
    });

    it("aperto non mostra la fattura, e senza collaboratore mette un trattino", async () => {
        api.getIntervention.mockResolvedValue({
            ...lab,
            status: "scheduled",
            settlement: null,
            invoiceNumber: null,
            invoiceDate: null,
            collaboratorId: null,
            collaboratorName: null,
        });
        await renderPage();

        expect(screen.getAllByText("Aperto").length).toBeGreaterThan(0);
        expect(screen.queryByText("Fattura")).not.toBeInTheDocument();
        expect(detailValue("Collaboratore")).toBe("-");
    });

    /** Prezzo più compenso del tecnico: la scheda lo somma da sé, senza orari. */
    it("mostra il totale, e niente orari", async () => {
        await renderPage();

        const euro = (text: string) => text.replace(/\s/g, " ");
        const totalCard = screen.getByText("Totale").closest("[data-slot='detail-stat']");
        expect(euro(totalCard?.textContent ?? "")).toContain("105,00 €");
        expect(screen.queryByText("Ora inizio")).not.toBeInTheDocument();
    });

    it("senza tecnico lo dice invece di mostrare una tabella vuota", async () => {
        api.getIntervention.mockResolvedValue({
            ...lab,
            technicianId: null,
            technicianName: null,
            technicianPrice: null,
        });
        await renderPage();

        expect(screen.getByText("Nessun tecnico associato a questo intervento.")).toBeInTheDocument();
    });

    /**
     * Il difetto del lampo dopo "Salva": `reload()` rimetteva `isLoading`, la pagina passava al
     * caricamento a tutta pagina e smontava il dialogo di modifica a metà salvataggio. Ora la
     * scheda resta, attenuata e `aria-busy`, fino ai dati nuovi.
     */
    it("dopo 'Salva' ricarica tenendo la scheda e il dialogo montati", async () => {
        editValues = { interventionId: 5, type: "lab", settlement: "invoiced", technicianId: 50, technicianPrice: 25 };
        await renderPage();

        let resolveReload!: (value: typeof lab) => void;
        api.getIntervention.mockReturnValueOnce(
            new Promise((resolve) => {
                resolveReload = resolve;
            })
        );

        await userEvent.click(screen.getByRole("button", { name: "Modifica intervento" }));
        await userEvent.click(screen.getByRole("button", { name: "Invia modifica" }));

        await waitFor(() => expect(api.getIntervention).toHaveBeenCalledTimes(2));

        // A metà ricaricamento: niente caricamento a tutta pagina, la scheda c'è ancora.
        expect(screen.queryByText("Caricamento in corso")).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Mario Rossi");
        expect(screen.getByRole("button", { name: "Invia modifica" })).toBeInTheDocument();

        resolveReload({ ...lab, price: 90 });

        await waitFor(() => {
            expect(
                screen.getByRole("heading", { level: 2, name: "Anagrafica" }).closest("[aria-busy='true']")
            ).toBeNull();
        });
        expect(editDialogMounts.count).toBe(1);
    });
});
