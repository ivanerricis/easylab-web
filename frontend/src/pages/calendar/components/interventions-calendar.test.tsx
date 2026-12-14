import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

// Il dialogo di creazione ha i suoi test, e qui aprirebbe chiamate all'API. Il doppio click su
// un giorno che lo apre non si prova: la selezione di react-big-calendar lavora sulle coordinate
// del mouse e sulle misure degli elementi, che in jsdom valgono sempre zero.
vi.mock("@/components/dialogs/create/createInterventionDialog", () => ({ default: () => null }));

import InterventionsCalendar from "./interventions-calendar";
import type { InterventionCalendarEvent } from "../hooks/useCalendarInterventions";
import type { InterventionSettlement } from "@/types/dtos";
import { renderWithProviders } from "@/test/render";
import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import { preferencesHydratedEvent } from "@/lib/preferencesSync";
import type { ReactElement } from "react";

const event: InterventionCalendarEvent = {
    id: 9,
    title: "Mario Rossi · Intervento in sede",
    start: new Date(2026, 8, 11, 9, 0),
    end: new Date(2026, 8, 11, 10, 30),
    resource: {
        id: 9,
        type: "customer_site",
        description: null,
        status: "scheduled",
        settlement: null,
        paymentMethod: "non_paid" as const,
        invoiceNumber: null,
        invoiceDate: null,
        interventionDate: "2026-09-11",
        startTime: "09:00:00",
        endTime: "10:30:00",
        customerId: 30,
        collaboratorId: 40,
        contractId: null,
        customer: "Mario Rossi",
        customerPhone: null,
        collaborator: "Luca",
        price: null,
        problem: null,
        deviceId: null,
        device: null,
        issueId: null,
        issue: null,
        password: null,
        dataBackup: false,
        charger: false,
        alerted: false,
        pickedUp: false,
        technicianId: null,
        technicianName: null,
        technicianPrice: null,
        totalPrice: null,
        createdAt: "2026-09-01T00:00:00.000Z",
        updatedAt: null,
    },
};

const renderCalendar = (
    onRangeChange = vi.fn(),
    {
        reactStrictMode = false,
        events = [event],
    }: { reactStrictMode?: boolean; events?: InterventionCalendarEvent[] } = {}
) => {
    renderWithProviders(
        <InterventionsCalendar
            events={events}
            isLoading={false}
            isInitialLoading={false}
            onCreateIntervention={vi.fn()}
            onRangeChange={onRangeChange}
        />,
        { reactStrictMode }
    );
    return onRangeChange;
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    Object.defineProperty(window, "innerWidth", { value: 1280, configurable: true, writable: true });
    vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["Date"] });
    // Venerdì 11 settembre 2026.
    vi.setSystemTime(new Date(2026, 8, 11, 10, 0));
});

afterEach(() => {
    vi.useRealTimers();
});

/**
 * react-big-calendar non chiama `onRangeChange` al montaggio: il primo intervallo lo calcola
 * il componente, e se sbagliasse il calendario resterebbe vuoto (o mostrerebbe meno giorni) fino
 * alla prima navigazione.
 */
describe("InterventionsCalendar: intervallo iniziale", () => {
    it("nella vista mese copre le settimane intere, da lunedì a domenica", () => {
        const onRangeChange = renderCalendar();

        // Il 1° settembre 2026 è martedì e il 30 è mercoledì.
        expect(onRangeChange).toHaveBeenCalledTimes(1);
        expect(onRangeChange).toHaveBeenCalledWith({ from: "2026-08-31", to: "2026-10-04" });
    });

    it("nella vista settimana parte dal lunedì", () => {
        localStorage.setItem("easylab-web-calendar-view", "week");

        expect(renderCalendar()).toHaveBeenCalledWith({ from: "2026-09-07", to: "2026-09-13" });
    });

    it("nella vista giorno è il giorno stesso", () => {
        localStorage.setItem("easylab-web-calendar-view", "day");

        expect(renderCalendar()).toHaveBeenCalledWith({ from: "2026-09-11", to: "2026-09-11" });
    });

    it("nella vista agenda sono i 30 giorni successivi", () => {
        localStorage.setItem("easylab-web-calendar-view", "agenda");

        expect(renderCalendar()).toHaveBeenCalledWith({ from: "2026-09-11", to: "2026-10-11" });
    });
});

describe("InterventionsCalendar", () => {
    it("mostra gli interventi e apre quello cliccato", async () => {
        renderCalendar();

        await userEvent.click(screen.getByText("Mario Rossi · Intervento in sede"));

        expect(navigate).toHaveBeenCalledWith("/interventions/9");
    });

    it("colora l'evento come la riga dello stesso intervento, sui token di stato", () => {
        const paidWithoutInvoice = {
            ...event,
            resource: { ...event.resource, status: "completed" as const, settlement: "paid" as const },
        };
        renderCalendar(vi.fn(), { events: [paidWithoutInvoice] });

        const rbcEvent = screen.getByText("Mario Rossi · Intervento in sede").closest<HTMLElement>(".rbc-event");

        // Lo stile in linea, non quello calcolato: da jsdom 31 il calcolato risolve var() e il token
        // non è definito nei test.
        expect(rbcEvent?.style.backgroundColor).toBe("var(--status-blue)");
    });

    it("mostra sempre la legenda dei sei colori", () => {
        renderCalendar();

        const legend = screen.getByRole("list", { name: "Legenda dei colori" });

        expect(legend.querySelectorAll("li")).toHaveLength(6);
        expect(legend).toHaveTextContent("Pagato (contanti o carta)");
    });

    it("ricorda la vista scelta e annuncia il nuovo intervallo", async () => {
        const onRangeChange = renderCalendar();

        await userEvent.click(screen.getByRole("button", { name: "Settimana" }));

        expect(localStorage.getItem("easylab-web-calendar-view")).toBe("week");
        await waitFor(() => {
            expect(onRangeChange).toHaveBeenLastCalledWith({ from: "2026-09-07", to: "2026-09-13" });
        });
    });

    it("navigando al mese successivo chiede il suo intervallo", async () => {
        const onRangeChange = renderCalendar();

        await userEvent.click(screen.getByRole("button", { name: "Avanti" }));

        // Ottobre 2026: dal lunedì 28 settembre alla domenica 1° novembre.
        await waitFor(() => {
            expect(onRangeChange).toHaveBeenLastCalledWith({ from: "2026-09-28", to: "2026-11-01" });
        });
    });

    /**
     * Non basta che parta la richiesta del nuovo intervallo: in sviluppo la barra restava su
     * "settembre 2026" e la griglia sul mese corrente anche dopo "Avanti" (vedi `date` nel
     * componente). Succedeva solo sotto `StrictMode`, come in `main.tsx`: per questo il test lo
     * accende, e controlla ciò che vede l'utente, compreso "Oggi" che riporta indietro.
     */
    // Quindici secondi invece dei cinque di default: quattro navigazioni con il calendario intero
    // ridisegnato in StrictMode (doppio render) prendono ~2s da sole, e nella suite completa, con
    // gli altri file in parallelo, hanno superato i 5s.
    it("Avanti, Indietro e Oggi cambiano il periodo mostrato nella barra", async () => {
        renderCalendar(vi.fn(), { reactStrictMode: true });

        expect(screen.getByText("settembre 2026")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Avanti" }));
        expect(await screen.findByText("ottobre 2026")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Avanti" }));
        expect(await screen.findByText("novembre 2026")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Indietro" }));
        expect(await screen.findByText("ottobre 2026")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Oggi" }));
        expect(await screen.findByText("settembre 2026")).toBeInTheDocument();
    }, 15000);

    it("segnala la vista attiva e la cambia", async () => {
        renderCalendar();

        expect(screen.getByRole("button", { name: "Mese" })).toHaveAttribute("aria-pressed", "true");

        await userEvent.click(screen.getByRole("button", { name: "Giorno" }));

        expect(screen.getByRole("button", { name: "Giorno" })).toHaveAttribute("aria-pressed", "true");
        expect(screen.getByRole("button", { name: "Mese" })).toHaveAttribute("aria-pressed", "false");
    });

    /**
     * Il calcolo dell'intervallo iniziale riproduce le regole della libreria: tornando al mese
     * di partenza, l'intervallo che annuncia lei deve coincidere con quello calcolato al montaggio.
     */
    it("l'intervallo iniziale coincide con quello che la libreria annuncia per lo stesso mese", async () => {
        const onRangeChange = renderCalendar();
        const initialRange = onRangeChange.mock.calls[0][0];

        await userEvent.click(screen.getByRole("button", { name: "Avanti" }));
        await userEvent.click(screen.getByRole("button", { name: "Indietro" }));

        await waitFor(() => {
            expect(onRangeChange).toHaveBeenCalledTimes(3);
        });
        expect(onRangeChange.mock.calls[2][0]).toEqual(initialRange);
    });
});

const eventLabel = "Mario Rossi, Intervento in sede, venerdì 11 settembre dalle 09:00 alle 10:30, Aperto";

/**
 * Da tastiera: nella vista mese l'evento non si raggiungeva con Tab (la libreria non gli dà
 * `tabIndex`), e dove si raggiungeva (settimana, giorno) Invio non faceva niente.
 */
describe("InterventionsCalendar: eventi da tastiera", () => {
    it.each([
        ["mese", "month", "{Enter}"],
        ["mese", "month", " "],
        ["settimana", "week", "{Enter}"],
        ["giorno", "day", " "],
    ])("nella vista %s l'evento si raggiunge con Tab e si apre con %j", async (_label, view, key) => {
        localStorage.setItem("easylab-web-calendar-view", view);
        renderCalendar();

        const eventButton = screen.getByRole("button", { name: eventLabel });
        expect(eventButton).toHaveAttribute("tabindex", "0");

        eventButton.focus();
        await userEvent.keyboard(key);

        expect(navigate).toHaveBeenCalledWith("/interventions/9");
    });

    it("gli altri tasti non aprono niente", async () => {
        renderCalendar();

        screen.getByRole("button", { name: eventLabel }).focus();
        await userEvent.keyboard("a");

        expect(navigate).not.toHaveBeenCalled();
    });

    it("nell'agenda l'evento è un pulsante, e Invio apre il dettaglio", async () => {
        localStorage.setItem("easylab-web-calendar-view", "agenda");
        renderCalendar();

        screen.getByRole("button", { name: eventLabel }).focus();
        await userEvent.keyboard("{Enter}");

        expect(navigate).toHaveBeenCalledWith("/interventions/9");
    });
});

/**
 * Il popup "+N altri". In jsdom le misure valgono zero e la libreria non limiterebbe le righe:
 * con un'altezza finta di 20px per ogni elemento, in ogni giorno ci sta un evento solo.
 */
describe('InterventionsCalendar: popup "+N altri"', () => {
    const crowdedDay = Array.from({ length: 4 }, (_, index) => ({
        ...event,
        id: 20 + index,
        title: `Cliente ${index + 1}`,
        resource: { ...event.resource, id: 20 + index, customer: `Cliente ${index + 1}` },
    }));

    beforeEach(() => {
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(
            DOMRect.fromRect({ x: 0, y: 0, width: 100, height: 20 })
        );
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("il pulsante dice quanti interventi nascosti ci sono per colore", () => {
        const withBilling = (
            id: number,
            billing: { status: "scheduled" | "completed"; settlement: InterventionSettlement | null }
        ) => ({
            ...event,
            id,
            title: `Cliente ${id}`,
            // Un `Date` per evento: la priorità di ordinamento viaggia sull'istanza.
            start: new Date(event.start),
            end: new Date(event.end),
            resource: { ...event.resource, id, ...billing },
        });
        const done = { status: "completed", settlement: "invoiced" } as const;
        renderCalendar(vi.fn(), {
            events: [
                withBilling(31, done),
                withBilling(32, done),
                withBilling(33, { ...done, settlement: "to_invoice" }),
                withBilling(34, { status: "scheduled", settlement: null }),
            ],
        });

        // Il primo posto va al rosso (aperto); nascosti restano gli altri tre.
        expect(screen.getByRole("button", { name: "+3 altri: 1 da fatturare, 2 fatturati" })).toBeInTheDocument();
        expect(screen.getByText("Cliente 34")).toBeInTheDocument();
    });

    it('si chiude con Esc, e il focus torna al "+N altri"', async () => {
        renderCalendar(vi.fn(), { events: crowdedDay });

        const showMore = screen.getByRole("button", { name: /^\+3 altri/ });
        await userEvent.click(showMore);
        expect(document.querySelector(".rbc-overlay")).toBeInTheDocument();

        await userEvent.keyboard("{Escape}");

        expect(document.querySelector(".rbc-overlay")).not.toBeInTheDocument();
        expect(showMore).toHaveFocus();
    });

    it("aperto da tastiera porta il focus sul primo intervento del popup", async () => {
        renderCalendar(vi.fn(), { events: crowdedDay });

        screen.getByRole("button", { name: /^\+3 altri/ }).focus();
        await userEvent.keyboard("{Enter}");

        await waitFor(() => {
            expect(document.activeElement?.closest(".rbc-overlay")).not.toBeNull();
        });
        expect(document.activeElement).toHaveAccessibleName(/^Cliente 1, /);
    });

    it("Esc senza popup aperto non fa niente", async () => {
        renderCalendar(vi.fn(), { events: crowdedDay });
        const onMouseDown = vi.fn();
        document.addEventListener("mousedown", onMouseDown);

        await userEvent.keyboard("{Escape}");

        document.removeEventListener("mousedown", onMouseDown);
        expect(onMouseDown).not.toHaveBeenCalled();
    });
});

/**
 * I filtri del calendario: la legenda spegne gli stati, poi Tipo e «Solo i miei». Il filtro lavora
 * sugli eventi già caricati e si ricorda nelle preferenze dell'account.
 */
describe("InterventionsCalendar: filtri", () => {
    const filtersKey = "easylab-web-calendar-filters";
    const invoiced = {
        ...event,
        id: 10,
        resource: {
            ...event.resource,
            id: 10,
            type: "remote" as const,
            customer: "Anna Bianchi",
            collaboratorId: 41,
            settlement: "invoiced" as InterventionSettlement,
        },
    };
    const invoicedLabel = /^Anna Bianchi, /;
    const openLabel = /^Mario Rossi, /;

    const renderWithCollaborator = (collaboratorId: number | null) => {
        const user = {
            id: 1,
            username: "mario",
            createdAt: "2026-01-01T00:00:00.000Z",
            mustChangePassword: false,
            active: true,
            isAdmin: false,
            twoFactorEnabled: false,
            twoFactorSetupRequired: false,
            collaboratorId,
        };
        const wrap = (ui: ReactElement) => (
            <AuthProviderContext.Provider value={{ ...initialAuthProviderState, user, isLoading: false }}>
                {ui}
            </AuthProviderContext.Provider>
        );

        renderWithProviders(
            wrap(
                <InterventionsCalendar
                    events={[event, invoiced]}
                    isLoading={false}
                    isInitialLoading={false}
                    onCreateIntervention={vi.fn()}
                    onRangeChange={vi.fn()}
                />
            )
        );
    };

    it("cliccando una voce della legenda nasconde gli eventi di quel colore e lo ricorda", async () => {
        renderCalendar(vi.fn(), { events: [event, invoiced] });
        const legendButton = screen.getByRole("button", { name: "Aperto", pressed: true });

        expect(screen.getByRole("button", { name: openLabel })).toBeInTheDocument();

        await userEvent.click(legendButton);

        expect(screen.getByRole("button", { name: "Aperto", pressed: false })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: openLabel })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: invoicedLabel })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(filtersKey) ?? "{}")).toEqual({ hidden: ["intervention.unpaid"] });

        await userEvent.click(screen.getByRole("button", { name: "Aperto", pressed: false }));

        expect(screen.getByRole("button", { name: openLabel })).toBeInTheDocument();
        expect(localStorage.getItem(filtersKey)).toBeNull();
    });

    it("sul telefono la legenda è di soli pallini e i filtri stanno nel pannello «Filtri»", async () => {
        const originalWidth = window.innerWidth;
        window.innerWidth = 375;

        try {
            renderCalendar(vi.fn(), { events: [event, invoiced] });

            // Niente pulsanti nella legenda: gli stati si accendono e spengono dal pannello.
            expect(screen.queryByRole("button", { name: "Aperto" })).not.toBeInTheDocument();
            await userEvent.click(screen.getByRole("button", { name: "Filtri" }));
            await userEvent.click(screen.getByRole("switch", { name: "Aperto" }));

            expect(screen.getByRole("switch", { name: "Aperto" })).not.toBeChecked();
            expect(JSON.parse(localStorage.getItem(filtersKey) ?? "{}")).toEqual({ hidden: ["intervention.unpaid"] });
            expect(screen.getByRole("button", { name: "Azzera" })).toBeEnabled();
        } finally {
            window.innerWidth = originalWidth;
        }
    });

    it("riparte dai filtri salvati e «Mostra tutti» li toglie", async () => {
        localStorage.setItem(filtersKey, JSON.stringify({ hidden: ["intervention.invoiced"] }));
        renderCalendar(vi.fn(), { events: [event, invoiced] });

        expect(screen.getByRole("button", { name: "Fatturato", pressed: false })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: invoicedLabel })).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Mostra tutti" }));

        expect(screen.getByRole("button", { name: invoicedLabel })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Mostra tutti" })).not.toBeInTheDocument();
    });

    it("rilegge i filtri quando arrivano le preferenze del server", () => {
        renderCalendar(vi.fn(), { events: [event, invoiced] });

        localStorage.setItem(filtersKey, JSON.stringify({ hidden: ["intervention.unpaid"] }));
        act(() => {
            window.dispatchEvent(new Event(preferencesHydratedEvent));
        });

        expect(screen.queryByRole("button", { name: openLabel })).not.toBeInTheDocument();
    });

    it("il menu Tipo mostra solo gli interventi di quel tipo", async () => {
        renderCalendar(vi.fn(), { events: [event, invoiced] });

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra per tipo" }));
        expect(screen.getByRole("option", { name: "Tutti i tipi" })).toBeInTheDocument();
        await userEvent.click(screen.getByRole("option", { name: "Intervento da remoto" }));

        expect(screen.queryByRole("button", { name: openLabel })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: invoicedLabel })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(filtersKey) ?? "{}")).toEqual({ type: "remote" });
    });

    it("«Solo i miei» tiene gli interventi del collaboratore dell'account", async () => {
        renderWithCollaborator(41);

        await userEvent.click(screen.getByRole("checkbox", { name: "Solo i miei" }));

        expect(screen.queryByRole("button", { name: openLabel })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: invoicedLabel })).toBeInTheDocument();
        expect(JSON.parse(localStorage.getItem(filtersKey) ?? "{}")).toEqual({ mine: true });
    });

    it("«Solo i miei» è spento e non filtra se l'account non ha un collaboratore", () => {
        localStorage.setItem(filtersKey, JSON.stringify({ mine: true }));
        renderWithCollaborator(null);

        expect(screen.getByRole("checkbox", { name: "Solo i miei" })).toBeDisabled();
        expect(screen.getByRole("button", { name: openLabel })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: invoicedLabel })).toBeInTheDocument();
    });
});
