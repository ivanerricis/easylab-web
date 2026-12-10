import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setStoredHiddenColumns } from "@/lib/theme";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

const api = {
    listReports: vi.fn(),
    createReport: vi.fn(),
    updateReport: vi.fn(),
    deleteReport: vi.fn(),
    getReportPrintUrl: vi.fn((id: number) => `/api/reports/${id}/print`),
    getReportsExportUrl: vi.fn((params: object) => `export:${JSON.stringify(params)}`),
};

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    const forward =
        (name: keyof typeof api) =>
        (...args: unknown[]) =>
            (api[name] as (...a: unknown[]) => unknown)(...args);
    return {
        ...errors,
        listReports: forward("listReports"),
        createReport: forward("createReport"),
        updateReport: forward("updateReport"),
        deleteReport: forward("deleteReport"),
        getReportPrintUrl: forward("getReportPrintUrl"),
        getReportsExportUrl: forward("getReportsExportUrl"),
    };
});

/**
 * Il cliente si risolve sul server (`resolveCustomerId`): qui lo decide il test. Dispositivo e
 * difetto arrivano già con l'id dal dialogo, quindi i cataloghi non si chiedono. Il mock sta un
 * livello sotto `submitNewReport` — che chiama `resolveReportReferences` dall'interno del suo
 * modulo, dove un mock di `@/lib/reportForm` non arriverebbe.
 */
const resolveCustomerId = vi.fn();

vi.mock("@/lib/customerLookup", async () => {
    const actual = await vi.importActual<typeof import("@/lib/customerLookup")>("@/lib/customerLookup");
    return { ...actual, resolveCustomerId: (...args: unknown[]) => resolveCustomerId(...args) };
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

/**
 * I dialoghi hanno i loro test (components/dialogs): qui vengono sostituiti da un pulsante che
 * consegna i valori scelti dal test, così si prova solo quello che la pagina ne fa.
 */
let createValues: unknown;
let createError: unknown;
let editValues: unknown;

vi.mock("@/components/dialogs/create/createReportDialog", () => ({
    default: ({ open, onSubmit }: { open: boolean; onSubmit: (values: unknown) => Promise<void> }) =>
        open ? (
            <button
                onClick={() =>
                    void onSubmit(createValues).catch((error: unknown) => {
                        createError = error;
                    })
                }
            >
                Invia creazione
            </button>
        ) : null,
}));

vi.mock("@/components/dialogs/edit/editReportDialog", () => ({
    default: ({
        open,
        reportId,
        customerName,
        onSubmit,
    }: {
        open: boolean;
        reportId: number | null;
        customerName: string;
        onSubmit: (values: unknown) => Promise<void>;
    }) =>
        open ? (
            <button onClick={() => void onSubmit(editValues)}>
                Invia modifica {reportId} {customerName}
            </button>
        ) : null,
}));

import ReportsPage from "./ReportsPage";

/**
 * I dialoghi si caricano pigramente, alla prima apertura: prima di dire che uno non si è aperto,
 * si aspetta che avrebbe fatto in tempo ad aprirsi, altrimenti il test passerebbe anche con il
 * dialogo in arrivo. Il tempo non è solo quello del modulo: React mostra il contenuto sospeso
 * almeno 300ms dopo il suo segnaposto, per non far lampeggiare la pagina.
 */
const settleLazyDialogs = () =>
    act(async () => {
        await import("@/components/dialogs/create/createReportDialog");
        await new Promise((resolve) => setTimeout(resolve, 500));
    });

/**
 * I test che aprono menu e select di Radix con userEvent superano i 5 secondi di default quando
 * girano insieme al resto della suite (da soli ne bastano due): stesso margine degli altri file
 * con dialoghi e select.
 */
vi.setConfig({ testTimeout: 20000 });
import { renderWithProviders } from "@/test/render";
import { currentLocation } from "@/test/currentLocation";
import { LocationProbe } from "@/test/locationProbe";

const buildReport = (id: number, overrides: Record<string, unknown> = {}) => ({
    id,
    customerId: 30,
    deviceId: 10,
    issueId: 20,
    collaboratorId: null,
    note: null,
    password: null,
    issueDescription: null,
    serviceDescription: null,
    dataBackup: false,
    charger: false,
    alerted: false,
    pickedUp: false,
    paymentMethod: "non_paid",
    invoiceNumber: null,
    invoiceDate: null,
    price: 0,
    customer: `Cliente ${id}`,
    customerPhone: "333",
    device: "Notebook",
    issue: "Schermo rotto",
    collaborator: "-",
    technicianName: null,
    technicianPrice: 0,
    totalPrice: 0,
    settlement: null,
    createdAt: "2026-09-01T10:00:00.000Z",
    updatedAt: null,
    ...overrides,
});

const page = (items: unknown[]) => ({ items, totalItems: items.length, page: 1, pageSize: 10, totalPages: 1 });

const baseEdit = {
    reportId: 1,
    customerId: 30,
    deviceId: 10,
    issueId: 20,
    collaboratorId: null,
    technicianId: null,
    technicianPrice: 0,
    issueDescription: null,
    serviceDescription: null,
    note: null,
    password: null,
    paymentMethod: "cash",
    invoiceNumber: null,
    invoiceDate: null,
    dataBackup: false,
    charger: false,
    alerted: false,
    pickedUp: false,
    settlement: null,
    internalPrice: 50,
};

const table = () => screen.getByRole("table");

const renderPage = async (route = "/reports") => {
    renderWithProviders(<ReportsPage />, { route });
    await within(table()).findByText("Cliente 1");
};

const submitEdit = async (values: Record<string, unknown>) => {
    editValues = { ...baseEdit, ...values };
    await userEvent.click(within(table()).getByRole("button", { name: "Modifica report 1" }));
    await userEvent.click(await screen.findByRole("button", { name: /Invia modifica/ }));
    await waitFor(() => {
        expect(api.updateReport).toHaveBeenCalled();
    });
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // I pulsanti di riga sono nascosti di serie (vedi `useHiddenColumns`): questi test li usano, quindi
    // si parte con la colonna Azioni mostrata. Quelli sulle colonne nascoste svuotano la preferenza.
    setStoredHiddenColumns("reports", ["settlement", "invoiceNumber", "!actions"]);
    api.listReports.mockResolvedValue(page([buildReport(1), buildReport(2, { settlement: "paid" })]));
    api.updateReport.mockResolvedValue({});
});

describe("ReportsPage", () => {
    it("mostra di default i report aperti, con le colonne Stato, Da fatturare e Azioni nascoste", async () => {
        localStorage.clear();
        await renderPage();

        expect(api.listReports).toHaveBeenCalledWith(expect.objectContaining({ status: "open" }));
        expect(within(table()).queryByRole("columnheader", { name: "Stato" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Colonne, 3 nascoste" })).toBeInTheDocument();
    });

    it("la colonna Stato si mostra dal menu, e lo stato di ogni riga è scritto", async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: /^Colonne/ }));
        await userEvent.click(screen.getByRole("menuitemcheckbox", { name: "Stato" }));
        await userEvent.keyboard("{Escape}");

        expect(within(table()).getAllByText("Aperto")).toHaveLength(1);
        expect(within(table()).getByText("Pagato")).toBeInTheDocument();
    });

    it("la colonna Fattura si mostra dal menu", async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: /^Colonne/ }));
        await userEvent.click(screen.getByRole("menuitemcheckbox", { name: "Fattura" }));
        await userEvent.keyboard("{Escape}");

        expect(within(table()).getByRole("columnheader", { name: "Fattura" })).toBeInTheDocument();
    });

    it('apre la creazione con "n"', async () => {
        await renderPage();
        expect(screen.queryByRole("button", { name: "Invia creazione" })).not.toBeInTheDocument();

        await userEvent.keyboard("n");

        expect(await screen.findByRole("button", { name: "Invia creazione" })).toBeInTheDocument();
    });

    /** La protezione che conta: "n" è una lettera, e nella ricerca si deve poter scrivere. */
    it('scrivendo nella ricerca, "n" non apre la creazione', async () => {
        await renderPage();

        await userEvent.type(screen.getByRole("searchbox"), "notebook");

        await settleLazyDialogs();
        expect(screen.queryByRole("button", { name: "Invia creazione" })).not.toBeInTheDocument();
        expect(screen.getByRole("searchbox")).toHaveValue("notebook");
    });

    /**
     * Con la ricerca già vuota, Esc toglie il focus invece di non fare niente: è quello che
     * serve per tornare a usare "n" senza un clic in mezzo.
     */
    it('con la ricerca vuota, Esc libera il focus e "n" torna a funzionare', async () => {
        await renderPage();
        const search = screen.getByRole("searchbox");
        await userEvent.click(search);
        expect(search).toHaveFocus();

        await userEvent.keyboard("{Escape}");
        expect(search).not.toHaveFocus();

        await userEvent.keyboard("n");
        expect(await screen.findByRole("button", { name: "Invia creazione" })).toBeInTheDocument();
    });

    /**
     * Con un menu aperto le lettere servono già a Radix per saltare alla voce che inizia così:
     * "n" deve restare al menu, non aprire anche la creazione dietro.
     */
    it('col menu "Colonne" aperto, "n" non apre la creazione', async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: /^Colonne/ }));
        await screen.findByRole("menu");
        await userEvent.keyboard("n");

        await settleLazyDialogs();
        expect(screen.queryByRole("button", { name: "Invia creazione" })).not.toBeInTheDocument();
    });

    it('con la tendina di un filtro aperta, "n" non apre la creazione', async () => {
        await renderPage();

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra per stato" }));
        await screen.findByRole("listbox");
        await userEvent.keyboard("n");

        await settleLazyDialogs();
        expect(screen.queryByRole("button", { name: "Invia creazione" })).not.toBeInTheDocument();
    });

    /**
     * Il dettaglio del difetto è un Popover, che a differenza di menu e tendine non si tiene le
     * lettere: senza la protezione, "n" lo lascerebbe aperto e gli spalancherebbe sopra la
     * creazione di un report.
     */
    it('col dettaglio di una cella aperto, "n" non apre la creazione', async () => {
        // Il Popover compare solo dove c'è il testo scritto a mano dietro la voce di catalogo.
        api.listReports.mockResolvedValue(
            page([buildReport(1, { issue: "Altro", issueDescription: "Non si accende più dopo la pioggia" })])
        );
        await renderPage();

        await userEvent.click(within(table()).getByRole("button", { name: "Altro" }));
        await screen.findByText("Non si accende più dopo la pioggia");
        await userEvent.keyboard("n");

        await settleLazyDialogs();
        expect(screen.queryByRole("button", { name: "Invia creazione" })).not.toBeInTheDocument();
    });

    /** Dalla dashboard si arriva qui con `?status=closed`: il filtro deve rispettarlo. */
    it("legge il filtro di stato dall'indirizzo", async () => {
        await renderPage("/reports?status=closed");

        expect(api.listReports).toHaveBeenCalledWith(expect.objectContaining({ status: "closed" }));
        expect(screen.getByRole("combobox", { name: "Filtra per stato" })).toHaveTextContent("Chiusi");
    });

    /**
     * Filtri, ordinamento, ricerca e pagina stanno nell'indirizzo: tornando da una scheda con
     * "Indietro" (o da un link) la lista si ripresenta com'era.
     */
    it("riprende ricerca, ordinamento, date e pagina dall'indirizzo", async () => {
        api.listReports.mockResolvedValue({ ...page([buildReport(1)]), totalItems: 40, totalPages: 4 });
        renderWithProviders(<ReportsPage />, {
            route: "/reports?status=all&q=rossi&sort=customer:asc&from=2026-09-01&to=2026-09-30&page=3",
        });
        await within(table()).findByText("Cliente 1");

        expect(api.listReports).toHaveBeenCalledTimes(1);
        expect(api.listReports).toHaveBeenCalledWith(
            expect.objectContaining({
                page: 3,
                search: "rossi",
                status: "all",
                sortBy: "customer",
                sortOrder: "asc",
                dateFrom: "2026-09-01",
                dateTo: "2026-09-30",
            })
        );
        expect(screen.getByRole("searchbox", { name: "Cerca report..." })).toHaveValue("rossi");
    });

    it("scrive la ricerca nell'indirizzo dopo la pausa, tornando alla prima pagina", async () => {
        api.listReports.mockResolvedValue({ ...page([buildReport(1)]), totalItems: 40, totalPages: 4 });
        renderWithProviders(
            <>
                <ReportsPage />
                <LocationProbe />
            </>,
            { route: "/reports?page=3&sort=customer:asc" }
        );
        await within(table()).findByText("Cliente 1");

        await userEvent.type(screen.getByRole("searchbox", { name: "Cerca report..." }), "mario");

        await waitFor(() => {
            expect(currentLocation().params).toEqual({ q: "mario", sort: "customer:asc" });
        });
        await waitFor(() => {
            expect(api.listReports).toHaveBeenLastCalledWith(expect.objectContaining({ search: "mario", page: 1 }));
        });
        // Una richiesta per la pagina iniziale e una per la ricerca, non una per tasto.
        expect(api.listReports).toHaveBeenCalledTimes(2);
    });

    it("un valore sconosciuto nell'indirizzo ricade sul default", async () => {
        await renderPage("/reports?sort=boh&from=ieri&page=-2");

        expect(api.listReports).toHaveBeenCalledWith(
            expect.objectContaining({ sortBy: "createdAt", sortOrder: "desc", dateFrom: undefined, page: 1 })
        );
    });

    /**
     * "Pulisci date" chiamava `onDateFromChange` e `onDateToChange` in sequenza: entrambi
     * scrivono nello stesso `URLSearchParams` tramite `updateParams`, e due chiamate
     * sincrone leggono lo stesso indirizzo di partenza — l'ultima vinceva e da sola
     * toglieva solo la data di fine, lasciando quella di inizio nell'indirizzo.
     */
    it("pulire le date le toglie entrambe dall'indirizzo", async () => {
        renderWithProviders(
            <>
                <ReportsPage />
                <LocationProbe />
            </>,
            { route: "/reports?from=2026-09-01&to=2026-09-30" }
        );
        await within(table()).findByText("Cliente 1");

        await userEvent.click(screen.getByRole("button", { name: "Pulisci date" }));

        await waitFor(() => {
            expect(currentLocation().params).toEqual({});
        });
    });

    it("cambiare filtro torna alla prima pagina e non tocca il resto", async () => {
        api.listReports.mockResolvedValue({ ...page([buildReport(1)]), totalItems: 40, totalPages: 4 });
        renderWithProviders(
            <>
                <ReportsPage />
                <LocationProbe />
            </>,
            { route: "/reports?page=2&q=rossi" }
        );
        await within(table()).findByText("Cliente 1");

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra per stato" }));
        await userEvent.click(await screen.findByRole("option", { name: "Chiusi" }));

        await waitFor(() => {
            expect(currentLocation().params).toEqual({ q: "rossi", status: "closed" });
        });
    });

    /** Le intestazioni ordinano come il menu "Ordina per", e scrivono lo stesso parametro. */
    it("ordina cliccando l'intestazione, e il menu resta allineato", async () => {
        renderWithProviders(
            <>
                <ReportsPage />
                <LocationProbe />
            </>,
            { route: "/reports?page=2" }
        );
        await within(table()).findByText("Cliente 1");

        // Di default si ordina per data di creazione, dalla più recente.
        expect(within(table()).getByRole("columnheader", { name: "Creato il" })).toHaveAttribute(
            "aria-sort",
            "descending"
        );

        await userEvent.click(within(table()).getByRole("button", { name: "Cliente" }));

        await waitFor(() => {
            expect(currentLocation().params).toEqual({ sort: "customer:asc" });
        });
        await waitFor(() => {
            expect(api.listReports).toHaveBeenLastCalledWith(
                expect.objectContaining({ sortBy: "customer", sortOrder: "asc", page: 1 })
            );
        });
        expect(screen.getByRole("combobox", { name: "Ordina per" })).toHaveTextContent("Cliente (A-Z)");

        await userEvent.click(within(table()).getByRole("button", { name: "Cliente" }));
        await waitFor(() => {
            expect(currentLocation().params).toEqual({ sort: "customer:desc" });
        });

        // Tornare all'ordinamento di default toglie il parametro.
        await userEvent.click(within(table()).getByRole("button", { name: "Creato il" }));
        await waitFor(() => {
            expect(currentLocation().params).toEqual({});
        });
    });

    it("nasconde le colonne scelte dal menu, e se lo ricorda", async () => {
        localStorage.clear();
        const { unmount } = renderWithProviders(<ReportsPage />, { route: "/reports" });
        await within(table()).findByText("Cliente 1");

        await userEvent.click(screen.getByRole("button", { name: /^Colonne/ }));
        // Il cliente identifica la riga: c'è, ma non si toglie.
        expect(screen.getByRole("menuitemcheckbox", { name: "Cliente" })).toHaveAttribute("aria-disabled", "true");
        await userEvent.click(screen.getByRole("menuitemcheckbox", { name: "Password" }));
        await userEvent.click(screen.getByRole("menuitemcheckbox", { name: "Backup dati" }));
        await userEvent.keyboard("{Escape}");

        expect(within(table()).queryByRole("columnheader", { name: "Password" })).not.toBeInTheDocument();
        expect(within(table()).queryByRole("columnheader", { name: "Backup dati" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Colonne, 5 nascoste" })).toBeInTheDocument();
        unmount();

        renderWithProviders(<ReportsPage />, { route: "/reports" });
        await within(table()).findByText("Cliente 1");
        expect(within(table()).queryByRole("columnheader", { name: "Password" })).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: /^Colonne/ }));
        await userEvent.click(screen.getByRole("menuitem", { name: "Mostra tutte" }));

        expect(within(table()).getByRole("columnheader", { name: "Password" })).toBeInTheDocument();
        expect(within(table()).getByRole("columnheader", { name: "Backup dati" })).toBeInTheDocument();
    });

    it("riordina le colonne dal menu, se lo ricorda e lo ripristina", async () => {
        const headers = () =>
            within(table())
                .getAllByRole("columnheader")
                .map((cell) => cell.textContent);
        const { unmount } = renderWithProviders(<ReportsPage />, { route: "/reports" });
        await within(table()).findByText("Cliente 1");
        const initial = headers();

        expect(initial.slice(0, 3)).toEqual(["ID", "Cliente", "Telefono"]);

        await userEvent.click(screen.getByRole("button", { name: /^Colonne/ }));
        await userEvent.click(screen.getByRole("menuitem", { name: "Sposta Cliente giù" }));
        await userEvent.keyboard("{Escape}");

        expect(headers().slice(0, 3)).toEqual(["ID", "Telefono", "Cliente"]);
        unmount();

        // Dopo un nuovo montaggio l'ordine è ancora quello scelto.
        renderWithProviders(<ReportsPage />, { route: "/reports" });
        await within(table()).findByText("Cliente 1");
        expect(headers().slice(0, 3)).toEqual(["ID", "Telefono", "Cliente"]);

        await userEvent.click(screen.getByRole("button", { name: /^Colonne/ }));
        await userEvent.click(screen.getByRole("menuitem", { name: "Ripristina ordine" }));

        expect(headers()).toEqual(initial);
    });

    it("ignora un filtro di stato sconosciuto nell'indirizzo", async () => {
        await renderPage("/reports?status=boh");

        expect(api.listReports).toHaveBeenCalledWith(expect.objectContaining({ status: "open" }));
    });

    /** L'esportazione è passata in Impostazioni → Esportazione: qui non deve ricomparire. */
    it("non ha il pulsante di esportazione", async () => {
        await renderPage();

        expect(screen.queryByRole("button", { name: /Esporta/ })).not.toBeInTheDocument();
    });

    it("apre la scheda e stampa dalla riga", async () => {
        await renderPage();

        // Niente più pulsante "Apri": la riga si apre con Invio (e col doppio clic).
        expect(within(table()).queryByRole("link", { name: /^Apri / })).not.toBeInTheDocument();
        fireEvent.keyDown(within(table()).getAllByRole("row")[1], { key: "Enter" });
        expect(navigate).toHaveBeenCalledWith(expect.stringMatching(/^\/reports\/\d+$/));
        await userEvent.click(within(table()).getByRole("button", { name: "Stampa report 1" }));

        expect(openPrintWindow).toHaveBeenCalledWith("/api/reports/1/print");
    });

    /** Il nome del cliente porta alla sua scheda; il doppio clic sul nome non apre anche il report. */
    it("il nome del cliente nella riga è un link alla sua scheda", async () => {
        await renderPage();

        const link = within(table()).getByRole("link", { name: "Cliente 1" });
        expect(link).toHaveAttribute("href", "/clients/30");

        await userEvent.dblClick(link);
        expect(navigate).not.toHaveBeenCalledWith("/reports/1");

        // Sul resto della riga il doppio clic continua ad aprire il report.
        await userEvent.dblClick(within(table()).getAllByText("Notebook")[0]);
        expect(navigate).toHaveBeenCalledWith("/reports/1");
    });

    it("passa al dialogo di modifica il report e il nome del cliente", async () => {
        await renderPage();

        await userEvent.click(within(table()).getByRole("button", { name: "Modifica report 2" }));

        expect(await screen.findByRole("button", { name: "Invia modifica 2 Cliente 2" })).toBeInTheDocument();
    });

    /**
     * Il tecnico viaggia nella stessa richiesta del report, e il server lo scrive nella stessa
     * transazione. Prima questa pagina (e la scheda, e la scheda tecnico) sceglieva fra quattro
     * casi — aggiungi, aggiorna il prezzo, sostituisci, togli — con richieste separate.
     */
    describe("tecnico esterno al salvataggio", () => {
        it("lo manda con il report, con il suo compenso", async () => {
            await renderPage();

            await submitEdit({ technicianId: 50, technicianPrice: 25 });

            await waitFor(() => {
                expect(api.updateReport).toHaveBeenCalledWith(
                    1,
                    expect.objectContaining({ price: 50, technicianId: 50, technicianPrice: 25 })
                );
            });
            await waitFor(() => {
                expect(api.listReports).toHaveBeenCalledTimes(2);
            });
        });

        it("senza tecnico manda null e compenso zero, così il server lo toglie", async () => {
            await renderPage();

            await submitEdit({ technicianId: null, technicianPrice: 40 });

            await waitFor(() => {
                expect(api.updateReport).toHaveBeenCalledWith(
                    1,
                    expect.objectContaining({ technicianId: null, technicianPrice: 0 })
                );
            });
        });
    });

    it("crea il report con i riferimenti risolti e offre di aprirlo o stamparlo", async () => {
        resolveCustomerId.mockResolvedValue(30);
        api.createReport.mockResolvedValue({ id: 99 });
        createValues = {
            customer: "Mario Rossi - 333",
            deviceType: "Notebook",
            issue: "Schermo rotto",
            issueDescription: null,
            password: "  ",
            notes: " Graffio sul coperchio ",
            charger: true,
            dataBackup: false,
            customerId: 30,
            deviceId: 10,
            issueId: 20,
        };
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Crea nuovo report" }));
        await userEvent.click(await screen.findByRole("button", { name: "Invia creazione" }));

        await waitFor(() => {
            expect(toastSuccess).toHaveBeenCalledWith("Report #99 creato", expect.any(Object));
        });
        expect(api.createReport).toHaveBeenCalledWith({
            deviceId: 10,
            issueId: 20,
            customerId: 30,
            note: "Graffio sul coperchio",
            password: null,
            issueDescription: null,
            dataBackup: false,
            charger: true,
        });

        const options = toastSuccess.mock.calls[0][1] as {
            action: { label: string; onClick: () => void };
            cancel: { label: string; onClick: () => void };
        };
        expect(options.action.label).toBe("Stampa");
        expect(options.cancel.label).toBe("Apri");
        options.action.onClick();
        options.cancel.onClick();
        expect(openPrintWindow).toHaveBeenCalledWith("/api/reports/99/print");
        expect(navigate).toHaveBeenCalledWith("/reports/99");
    });

    /** Prima una finestra del browser bloccava la pagina con la domanda; ora si stampa solo se lo si chiede. */
    it("non stampa da solo dopo la creazione", async () => {
        resolveCustomerId.mockResolvedValue(30);
        api.createReport.mockResolvedValue({ id: 99 });
        createValues = {
            notes: "",
            password: "",
            charger: false,
            dataBackup: false,
            issueDescription: null,
            customerId: 30,
            deviceId: 10,
            issueId: 20,
        };
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Crea nuovo report" }));
        await userEvent.click(await screen.findByRole("button", { name: "Invia creazione" }));

        await waitFor(() => {
            expect(api.listReports).toHaveBeenCalledTimes(2);
        });
        expect(openPrintWindow).not.toHaveBeenCalled();
    });

    /**
     * L'errore lo mostra il dialogo, che resta aperto: la pagina deve solo farglielo arrivare.
     * Prima lo mostrava anche la pagina, e ogni errore di creazione compariva due volte.
     */
    it("lascia al dialogo l'errore di creazione, senza mostrarlo una seconda volta", async () => {
        createError = undefined;
        resolveCustomerId.mockRejectedValueOnce(new Error("Seleziona un cliente esistente o creane uno nuovo."));
        createValues = {};
        await renderPage();

        await userEvent.click(screen.getByRole("button", { name: "Crea nuovo report" }));
        await act(async () => {
            await userEvent.click(await screen.findByRole("button", { name: "Invia creazione" }));
        });

        await waitFor(() => {
            expect(createError).toEqual(new Error("Seleziona un cliente esistente o creane uno nuovo."));
        });
        expect(toastError).not.toHaveBeenCalled();
        expect(api.createReport).not.toHaveBeenCalled();
    });

    it("elimina un report dopo la conferma", async () => {
        api.deleteReport.mockResolvedValue({});
        await renderPage();

        await userEvent.click(within(table()).getByRole("button", { name: "Elimina report 1" }));
        const dialog = screen.getByRole("dialog", { name: "Elimina report" });
        await userEvent.type(within(dialog).getByLabelText("Digita ELIMINA per confermare"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() => {
            expect(api.deleteReport).toHaveBeenCalledWith(1);
        });
        expect(toastSuccess).toHaveBeenCalledWith("Report eliminato con successo");
    });
});
