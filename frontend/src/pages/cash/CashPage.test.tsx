import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const listCashMovements = vi.fn();
const getCashSummary = vi.fn();
const deleteCashMovement = vi.fn();
const createCashMovement = vi.fn();
const updateCashMovement = vi.fn();
const getMissingCashInterventionRefs = vi.fn();

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        listCashMovements: (...args: unknown[]) => listCashMovements(...args),
        getCashSummary: (...args: unknown[]) => getCashSummary(...args),
        deleteCashMovement: (...args: unknown[]) => deleteCashMovement(...args),
        createCashMovement: (...args: unknown[]) => createCashMovement(...args),
        updateCashMovement: (...args: unknown[]) => updateCashMovement(...args),
        getMissingCashInterventionRefs: (...args: unknown[]) => getMissingCashInterventionRefs(...args),
        getCashPrintUrl: () => "/api/cash/print",
    };
});

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));

vi.mock("sonner", () => ({ toast }));

import CashPage from "./CashPage";
import { renderWithProviders } from "@/test/render";

const movement = (id: number, kind: string, extra: Record<string, unknown> = {}) => ({
    id,
    kind,
    amount: 100,
    occurredAt: "2026-12-09T10:20:00.000Z",
    reason: null,
    interventionId: null,
    customer: null,
    description: null,
    createdBy: "Tommaso",
    balance: 500,
    createdAt: "2026-12-09T10:20:00.000Z",
    updatedAt: null,
    ...extra,
});

const labRow = movement(1, "intervention", {
    interventionId: 1471,
    customer: "Verdi Anna",
    description: "Smartphone, recupero dati",
    amount: 150,
});
const interventionRow = movement(2, "intervention", {
    interventionId: 312,
    customer: "Neri Srl",
    description: "Assistenza in sede",
});
const depositRow = movement(3, "deposit", { reason: "Fondo cassa per il resto", createdBy: "Ivan", amount: 200 });
const withdrawalRow = movement(4, "withdrawal", { reason: "Vetro display per #1471", createdBy: "Ivan", amount: 70 });

const page = (items: unknown[]) => ({ items, totalItems: items.length, page: 1, pageSize: 10, totalPages: 1 });

const summary = {
    balance: 999.5,
    openingBalance: 100,
    closingBalance: 999.5,
    totals: {
        intervention: { amount: 250, count: 2 },
        deposit: { amount: 333, count: 1 },
        withdrawal: { amount: 77, count: 1 },
    },
};

const renderPage = (route = "/cash") => renderWithProviders(<CashPage />, { route });

const table = () => screen.getByRole("table");

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    listCashMovements.mockResolvedValue(page([labRow, interventionRow, depositRow, withdrawalRow]));
    getCashSummary.mockResolvedValue(summary);
    deleteCashMovement.mockResolvedValue(depositRow);
    getMissingCashInterventionRefs.mockResolvedValue([]);
});

describe("CashPage", () => {
    it("mostra il titolo, i quattro riquadri e i tre pulsanti", async () => {
        renderPage();

        expect(screen.getByRole("heading", { name: "Cassa" })).toBeInTheDocument();
        expect(await screen.findByText(/999,50/)).toBeInTheDocument();
        expect(screen.getByText("Saldo oggi")).toBeInTheDocument();
        // Gli altri riquadri sono totali del periodo scelto, e lo dicono.
        for (const label of ["Incassi interventi del periodo", "Aggiunte del periodo", "Prelievi del periodo"]) {
            expect(screen.getByText(label)).toBeInTheDocument();
        }
        expect(screen.getByText(/250,00/)).toBeInTheDocument(); // interventi
        expect(screen.getByText(/333,00/)).toBeInTheDocument();
        expect(screen.getByText(/77,00/)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /Stampa resoconto/ })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /^Prelievo/ })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: /^Aggiunta/ })).toBeInTheDocument();
    });

    it("il pulsante «Prelievo» non è rosso pieno (quello è dell'eliminazione)", async () => {
        renderPage();

        const button = await screen.findByRole("button", { name: /^Prelievo/ });
        expect(button).toHaveAttribute("data-variant", "outline");
        expect(button).toHaveClass("text-destructive-text");
    });

    it("chiede movimenti e riquadri del mese in corso, dal più recente", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");

        expect(listCashMovements).toHaveBeenCalledWith(
            expect.objectContaining({
                sortOrder: "desc",
                dateFrom: expect.stringMatching(/^\d{4}-\d{2}-01$/),
                dateTo: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
            })
        );
        expect(getCashSummary).toHaveBeenCalledWith(
            expect.objectContaining({ dateFrom: expect.any(String), dateTo: expect.any(String) }),
            expect.anything()
        );
    });

    it("le date dell'indirizzo e il tipo scelto arrivano alla richiesta", async () => {
        renderPage("/cash?from=2026-01-01&to=2026-12-31&kind=withdrawal");
        await within(table()).findByText("Fondo cassa per il resto");

        expect(listCashMovements).toHaveBeenCalledWith(
            expect.objectContaining({ dateFrom: "2026-01-01", dateTo: "2026-12-31", kind: "withdrawal" })
        );
    });

    it("le frecce sfogliano i mesi interi, anche a cavallo dell'anno", async () => {
        renderPage("/cash?from=2026-01-01&to=2026-01-31");
        await within(table()).findByText("Fondo cassa per il resto");
        expect(screen.getByText("gennaio 2026")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Mese precedente" }));

        await waitFor(() =>
            expect(listCashMovements).toHaveBeenLastCalledWith(
                expect.objectContaining({ dateFrom: "2025-12-01", dateTo: "2025-12-31" })
            )
        );
        expect(screen.getByText("dicembre 2025")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Mese successivo" }));
        await userEvent.click(screen.getByRole("button", { name: "Mese successivo" }));

        await waitFor(() =>
            expect(listCashMovements).toHaveBeenLastCalledWith(
                expect.objectContaining({ dateFrom: "2026-02-01", dateTo: "2026-02-28" })
            )
        );
    });

    it("cambiando mese non lascia i totali di quello di prima mentre carica", async () => {
        renderPage("/cash?from=2026-01-01&to=2026-01-31");
        expect(await screen.findByText(/333/)).toBeInTheDocument();
        getCashSummary.mockReturnValue(new Promise(() => {}));

        await userEvent.click(screen.getByRole("button", { name: "Mese precedente" }));

        await waitFor(() => expect(screen.queryByText(/333/)).not.toBeInTheDocument());
    });

    it("con un periodo libero le frecce partono dal mese della data «Dal»", async () => {
        renderPage("/cash?from=2026-03-10&to=2026-05-20");
        await within(table()).findByText("Fondo cassa per il resto");
        expect(screen.queryByText(/marzo 2026/)).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Mese successivo" }));

        await waitFor(() =>
            expect(listCashMovements).toHaveBeenLastCalledWith(
                expect.objectContaining({ dateFrom: "2026-04-01", dateTo: "2026-04-30" })
            )
        );
    });

    it("le righe automatiche rimandano all'intervento, con cliente e descrizione", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");

        expect(within(table()).getByRole("link", { name: "Intervento #1471" })).toHaveAttribute(
            "href",
            "/interventions/1471"
        );
        expect(within(table()).getByRole("link", { name: "Intervento #312" })).toHaveAttribute(
            "href",
            "/interventions/312"
        );
        expect(within(table()).getByText(/Verdi Anna/)).toBeInTheDocument();
        expect(within(table()).getByText(/Smartphone, recupero dati/)).toBeInTheDocument();
    });

    it("in «Registrato da» le righe degli interventi dicono Automatico e chi le ha causate", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");

        expect(within(table()).getAllByText("Automatico (Tommaso)")).toHaveLength(2);
        expect(within(table()).getAllByText("Ivan")).toHaveLength(2);
    });

    it("ogni #numero nella motivazione di un movimento manuale è un link all'intervento", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");

        expect(within(table()).getByRole("link", { name: "#1471" })).toHaveAttribute("href", "/interventions/1471");
    });

    it("Modifica ed Elimina ci sono solo per aggiunte e prelievi", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");

        expect(within(table()).getAllByRole("button", { name: /^Modifica / })).toHaveLength(2);
        expect(within(table()).getAllByRole("button", { name: /^Elimina / })).toHaveLength(2);
        expect(within(table()).getByRole("button", { name: /^Modifica aggiunta/ })).toBeInTheDocument();
        expect(within(table()).getByRole("button", { name: /^Elimina prelievo/ })).toBeInTheDocument();
    });

    it("«Prelievo» apre il dialogo di un nuovo prelievo", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");

        await userEvent.click(screen.getByRole("button", { name: /^Prelievo/ }));

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("Nuovo prelievo")).toBeInTheDocument();
    });

    it("«Modifica» apre il dialogo con la motivazione del movimento", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");

        await userEvent.click(within(table()).getByRole("button", { name: /^Modifica aggiunta/ }));

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("Modifica aggiunta")).toBeInTheDocument();
        expect(within(dialog).getByLabelText(/Motivazione/)).toHaveValue("Fondo cassa per il resto");
    });

    it("«Elimina» chiede di digitare ELIMINA, poi cancella e ricarica righe e riquadri", async () => {
        renderPage();
        await within(table()).findByText("Fondo cassa per il resto");
        const listCalls = listCashMovements.mock.calls.length;
        const summaryCalls = getCashSummary.mock.calls.length;

        await userEvent.click(within(table()).getByRole("button", { name: /^Elimina aggiunta/ }));

        const dialog = await screen.findByRole("dialog");
        await userEvent.type(within(dialog).getByRole("textbox"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() => expect(deleteCashMovement).toHaveBeenCalledWith(3));
        await waitFor(() => expect(listCashMovements.mock.calls.length).toBeGreaterThan(listCalls));
        await waitFor(() => expect(getCashSummary.mock.calls.length).toBeGreaterThan(summaryCalls));
    });

    it("«Stampa resoconto» apre il dialogo con il periodo in vista", async () => {
        renderPage("/cash?from=2026-01-01&to=2026-12-31");
        await within(table()).findByText("Fondo cassa per il resto");

        await userEvent.click(screen.getByRole("button", { name: /Stampa resoconto/ }));

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText("Stampa resoconto di cassa")).toBeInTheDocument();
        expect(within(dialog).getByText("01/01/2026")).toBeInTheDocument();
        expect(within(dialog).getByText("31/12/2026")).toBeInTheDocument();
    });

    it("senza movimenti dice che il periodo è vuoto", async () => {
        listCashMovements.mockResolvedValue(page([]));
        renderPage();

        expect((await screen.findAllByText("Nessun movimento nel periodo.")).length).toBeGreaterThan(0);
    });
});
