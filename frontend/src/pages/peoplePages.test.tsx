import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

const api = vi.hoisted(() => ({
    listCollaborators: vi.fn(),
    getCollaborator: vi.fn(),
    listTechnicians: vi.fn(),
    getTechnician: vi.fn(),
    listInterventions: vi.fn(),
    updateIntervention: vi.fn(),
    updateCollaborator: vi.fn(),
    updateTechnician: vi.fn(),
    deleteCollaborator: vi.fn(),
    deleteTechnician: vi.fn(),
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
        createCollaborator: vi.fn(),
        createTechnician: vi.fn(),
        getCollaboratorInterventionsPrintUrl: (id: number) => `interventions:${id}`,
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

vi.mock("@/components/dialogs/edit/editInterventionDialog", () => ({
    default: ({
        open,
        interventionId,
        onSubmit,
    }: {
        open: boolean;
        interventionId: number;
        onSubmit: (v: unknown) => Promise<void>;
    }) => (open ? <button onClick={() => void onSubmit(editValues)}>Invia modifica {interventionId}</button> : null),
}));

import CollaboratorPage from "./collaborators/CollaboratorPage";
import CollaboratorsPage from "./collaborators/CollaboratorsPage";
import TechnicianPage from "./technicians/TechnicianPage";
import TechniciansPage from "./technicians/TechniciansPage";
import { renderWithProviders } from "@/test/render";

const timestamps = { createdAt: "2026-01-01T00:00:00.000Z", updatedAt: null };
const page = (items: unknown[]) => ({ items, totalItems: items.length, page: 1, pageSize: 10, totalPages: 1 });

/** Un intervento in laboratorio (ex report) affidato a un tecnico esterno. */
const labRow = {
    id: 5,
    type: "lab",
    status: "scheduled",
    customer: "Mario Rossi",
    customerPhone: "333",
    device: "Notebook",
    issue: "Schermo rotto",
    settlement: null,
    technicianPrice: 25,
    totalPrice: 105,
    createdAt: "2026-09-01T10:00:00.000Z",
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    api.getCollaborator.mockResolvedValue({
        id: 40,
        firstName: "Luca",
        lastName: "Bianchi",
        phoneNumber: null,
        ...timestamps,
    });
    api.listInterventions.mockResolvedValue(page([labRow]));
    api.getTechnician.mockResolvedValue({
        id: 50,
        firstName: "Paolo",
        lastName: "Neri",
        phoneNumber: "320 1234567",
        vatNumber: "IT123",
        ...timestamps,
    });
    api.updateIntervention.mockResolvedValue({});
});

describe("CollaboratorPage", () => {
    const renderPage = async (id = "40") => {
        renderWithProviders(<CollaboratorPage />, { route: `/collaborators/${id}`, path: "/collaborators/:id" });
        await screen.findByRole("heading", { level: 1 });
    };

    it("mostra il nome e gli interventi del collaboratore", async () => {
        await renderPage();

        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Luca Bianchi");
        // Per id, come la scheda del tecnico: non più l'elenco intero per usarne uno.
        expect(api.getCollaborator).toHaveBeenCalledWith(40);
        expect(api.listCollaborators).not.toHaveBeenCalled();
        expect(api.listInterventions).toHaveBeenCalledWith(
            expect.objectContaining({ collaboratorId: 40, status: "all" })
        );
        expect(await within(screen.getByRole("table")).findByText("Mario Rossi")).toBeInTheDocument();
    });

    it("senza interventi lo dice nella tabella", async () => {
        api.listInterventions.mockResolvedValue(page([]));
        await renderPage();

        expect(
            await within(screen.getByRole("table")).findByText("Nessun intervento associato a questo collaboratore.")
        ).toBeInTheDocument();
    });

    it("mostra i dati del collaboratore e li modifica dalla scheda", async () => {
        api.updateCollaborator.mockResolvedValue({
            id: 40,
            firstName: "Luca",
            lastName: "Verdi",
            phoneNumber: "333 111",
            ...timestamps,
        });
        await renderPage();

        expect(screen.getByText("Collaboratore dal")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Modifica collaboratore" }));
        const dialog = await screen.findByRole("dialog");
        const lastName = within(dialog).getByLabelText("Cognome");
        await userEvent.clear(lastName);
        await userEvent.type(lastName, "Verdi");
        await userEvent.type(within(dialog).getByLabelText("Telefono"), " 333 111 ");
        await userEvent.click(within(dialog).getByRole("button", { name: /Salva/ }));

        await waitFor(() => {
            expect(api.updateCollaborator).toHaveBeenCalledWith(40, {
                firstName: "Luca",
                lastName: "Verdi",
                phoneNumber: "333 111",
            });
        });
        // Intestazione e riquadro prendono il collaboratore restituito dal server.
        expect(await screen.findByRole("heading", { level: 1, name: "Luca Verdi" })).toBeInTheDocument();
        expect(screen.getByText("333 111")).toBeInTheDocument();
    });

    it("stampa il resoconto degli interventi", async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Stampa resoconto interventi" }));
        await userEvent.click(screen.getByRole("button", { name: "Stampa" }));
        await userEvent.click(screen.getByRole("button", { name: "Stampa tutto" }));
        expect(openPrintWindow).toHaveBeenLastCalledWith("interventions:40");
    });

    it("elimina il collaboratore e torna all'elenco", async () => {
        api.deleteCollaborator.mockResolvedValue({});
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Elimina collaboratore" }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent("Luca Bianchi");
        await confirmDelete();

        await waitFor(() => {
            expect(navigate).toHaveBeenCalledWith("/collaborators", { replace: true });
        });
        expect(api.deleteCollaborator).toHaveBeenCalledWith(40);
        expect(toastSuccess).toHaveBeenCalledWith("Collaboratore eliminato con successo");
    });

    it("mostra 'non trovato' con un id non valido", async () => {
        renderWithProviders(<CollaboratorPage />, { route: "/collaborators/x", path: "/collaborators/:id" });

        expect(await screen.findByRole("heading", { name: "Collaboratore non trovato" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Vai ai collaboratori" })).toHaveAttribute("href", "/collaborators");
        expect(navigate).not.toHaveBeenCalled();
        expect(toastError).not.toHaveBeenCalled();
    });
});

describe("TechnicianPage", () => {
    const renderPage = async () => {
        renderWithProviders(<TechnicianPage />, { route: "/technicians/50", path: "/technicians/:id" });
        await screen.findByRole("heading", { level: 1 });
    };

    it("mostra i dati del tecnico e gli interventi aperti che gli sono affidati", async () => {
        await renderPage();

        expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Paolo Neri");
        expect(screen.getByText("IT123")).toBeInTheDocument();
        expect(api.listInterventions).toHaveBeenCalledWith(
            expect.objectContaining({ technicianId: 50, status: "open" })
        );
        expect(await within(screen.getByRole("table")).findByText("Mario Rossi")).toBeInTheDocument();
    });

    it("modifica i dati del tecnico dalla scheda", async () => {
        api.updateTechnician.mockResolvedValue({
            id: 50,
            firstName: "Paolo",
            lastName: "Neri",
            phoneNumber: "320",
            vatNumber: "IT999",
            ...timestamps,
        });
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Modifica tecnico" }));
        const dialog = await screen.findByRole("dialog");
        const vatNumber = within(dialog).getByLabelText("Partita IVA");
        await userEvent.clear(vatNumber);
        await userEvent.type(vatNumber, "IT999");
        await userEvent.click(within(dialog).getByRole("button", { name: /Salva/ }));

        await waitFor(() => {
            expect(api.updateTechnician).toHaveBeenCalledWith(
                50,
                expect.objectContaining({ firstName: "Paolo", vatNumber: "IT999" })
            );
        });
        expect(await screen.findByText("IT999")).toBeInTheDocument();
    });

    it("modifica un intervento dalla scheda e ricarica l'elenco", async () => {
        editValues = {
            interventionId: 5,
            type: "lab",
            settlement: null,
            paymentMethod: "non_paid",
            price: 80,
            invoiceNumber: null,
            invoiceDate: null,
            description: null,
            problem: null,
            note: null,
            collaboratorId: null,
            contractId: null,
            customerDeviceId: null,
            interventionDate: "2026-09-01",
            startTime: null,
            endTime: null,
            deviceId: 10,
            issueId: 21,
            password: null,
            dataBackup: false,
            charger: false,
            alerted: false,
            pickedUp: false,
            technicianId: 50,
            technicianPrice: 30,
        };
        await renderPage();

        const table = screen.getByRole("table");
        await userEvent.click(await within(table).findByRole("button", { name: /Modifica intervento 5/ }));
        await userEvent.click(await screen.findByRole("button", { name: "Invia modifica 5" }));

        await waitFor(() => {
            expect(api.updateIntervention).toHaveBeenCalledWith(
                5,
                expect.objectContaining({ technicianId: 50, technicianPrice: 30 })
            );
        });
        await waitFor(() => {
            expect(api.listInterventions).toHaveBeenCalledTimes(2);
        });
    });

    it("elimina il tecnico e torna all'elenco", async () => {
        api.deleteTechnician.mockResolvedValue({});
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Elimina tecnico" }));
        const dialog = await screen.findByRole("dialog");
        expect(dialog).toHaveTextContent("Paolo Neri");
        await confirmDelete();

        await waitFor(() => {
            expect(navigate).toHaveBeenCalledWith("/technicians", { replace: true });
        });
        expect(api.deleteTechnician).toHaveBeenCalledWith(50);
    });
});

describe("elenchi di collaboratori e tecnici", () => {
    it("aprono la scheda dalla riga", async () => {
        api.listCollaborators.mockResolvedValue(
            page([{ id: 40, firstName: "Luca", lastName: "Bianchi", phoneNumber: null, ...timestamps }])
        );
        api.listTechnicians.mockResolvedValue(
            page([{ id: 50, firstName: "Paolo", lastName: "Neri", phoneNumber: null, vatNumber: null, ...timestamps }])
        );

        // Niente pulsante "Apri": il doppio clic e Invio sulla riga navigano.
        const { unmount } = renderWithProviders(<CollaboratorsPage />);
        await userEvent.dblClick(await within(screen.getByRole("table")).findByText("Luca"));
        expect(navigate).toHaveBeenCalledWith("/collaborators/40");
        unmount();

        renderWithProviders(<TechniciansPage />);
        await within(screen.getByRole("table")).findByText("Paolo");
        fireEvent.keyDown(within(screen.getByRole("table")).getAllByRole("row")[1], { key: "Enter" });
        expect(navigate).toHaveBeenCalledWith("/technicians/50");
    });
});
