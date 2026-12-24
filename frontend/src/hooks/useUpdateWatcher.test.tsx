import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getUpdateState = vi.fn();

vi.mock("@/lib/api", () => ({
    getUpdateState: (...args: unknown[]) => getUpdateState(...args),
}));

import { BusyGuardProvider } from "@/components/busy-guard-provider";
import { useUpdateWatcher } from "./useUpdateWatcher";

const Watcher = () => {
    const { scheduledAt } = useUpdateWatcher();
    return <p data-testid="scheduled-at">{scheduledAt ?? "nessuna"}</p>;
};

const reload = vi.fn();

/** Fa girare il timer di un giro e lascia risolvere la promessa della richiesta. */
const nextPoll = async () => {
    await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
    });
};

const renderWatcher = async () => {
    render(
        <BusyGuardProvider>
            <Watcher />
        </BusyGuardProvider>
    );
    // Il primo giro parte al montaggio, senza aspettare l'intervallo.
    await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
    });
};

beforeEach(() => {
    vi.useFakeTimers();
    getUpdateState.mockReset();
    reload.mockReset();
    Object.defineProperty(window, "location", {
        value: { ...window.location, reload },
        configurable: true,
        writable: true,
    });
});

afterEach(() => {
    vi.useRealTimers();
});

describe("useUpdateWatcher", () => {
    it("non mostra nulla quando nessun aggiornamento è in corso", async () => {
        getUpdateState.mockResolvedValue({ state: "idle" });

        await renderWatcher();
        await nextPoll();

        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(reload).not.toHaveBeenCalled();
    });

    it("blocca la scheda durante l'aggiornamento e la ricarica quando riesce", async () => {
        getUpdateState.mockResolvedValue({ state: "running" });

        await renderWatcher();

        expect(screen.getByRole("alertdialog")).toHaveTextContent("Aggiornamento in corso...");

        getUpdateState.mockResolvedValue({ state: "success" });
        await nextPoll();

        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(reload).toHaveBeenCalledTimes(1);
    });

    /**
     * Mentre i container si ricostruiscono il backend non risponde: se un errore di rete
     * togliesse il blocco, l'utente tornerebbe a scrivere proprio mentre girano le migrazioni.
     */
    /** Le altre postazioni non lanciano l'aggiornamento: le fasi le leggono dallo stato del server. */
    it("mostra le fasi anche sulle schede che non hanno lanciato l'aggiornamento", async () => {
        getUpdateState.mockResolvedValue({ state: "running", phase: "build" });

        await renderWatcher();

        expect(screen.getByText("Ricostruzione dei container", { selector: "li *" })).toBeInTheDocument();
        expect(screen.getByText("Verifica della firma del commit", { selector: "li *" })).toBeInTheDocument();
    });

    it("tiene il blocco quando il backend non risponde", async () => {
        getUpdateState.mockResolvedValue({ state: "running" });
        await renderWatcher();

        getUpdateState.mockRejectedValue(new Error("Network Error"));
        await nextPoll();
        await nextPoll();

        expect(screen.getByRole("alertdialog")).toBeInTheDocument();
        expect(reload).not.toHaveBeenCalled();
    });

    it("toglie il blocco senza ricaricare quando l'aggiornamento fallisce", async () => {
        getUpdateState.mockResolvedValue({ state: "running" });
        await renderWatcher();

        getUpdateState.mockResolvedValue({ state: "failed" });
        await nextPoll();

        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
        expect(reload).not.toHaveBeenCalled();
    });

    it("non ricarica per un 'success' di un aggiornamento che non ha visto partire", async () => {
        getUpdateState.mockResolvedValue({ state: "success" });

        await renderWatcher();
        await nextPoll();

        expect(reload).not.toHaveBeenCalled();
    });

    /**
     * Il 2026-09-15 il controllo era stato fermato con la scheda nascosta, per risparmiare
     * richieste, ed è stato tolto lo stesso giorno: una postazione in background non vedeva
     * partire l'aggiornamento, e tornata in vista leggeva "success" senza sapere di doverlo
     * considerare suo, quindi restava con la versione vecchia. Deve vedere tutto il giro.
     */
    it("continua a interrogare con la scheda nascosta, e ricarica a fine aggiornamento", async () => {
        const setHidden = (hidden: boolean) => {
            Object.defineProperty(document, "hidden", { value: hidden, configurable: true });
            document.dispatchEvent(new Event("visibilitychange"));
        };
        getUpdateState.mockResolvedValue({ state: "idle" });
        await renderWatcher();

        try {
            act(() => setHidden(true));

            getUpdateState.mockResolvedValue({ state: "running" });
            await nextPoll();
            getUpdateState.mockResolvedValue({ state: "success" });
            await nextPoll();

            expect(reload).toHaveBeenCalledTimes(1);
        } finally {
            Object.defineProperty(document, "hidden", { value: false, configurable: true });
        }
    });

    it("smette di interrogare allo smontaggio", async () => {
        getUpdateState.mockResolvedValue({ state: "idle" });
        const { unmount } = render(
            <BusyGuardProvider>
                <Watcher />
            </BusyGuardProvider>
        );
        await act(async () => {
            await vi.advanceTimersByTimeAsync(0);
        });
        const callsAtUnmount = getUpdateState.mock.calls.length;

        unmount();
        await act(async () => {
            await vi.advanceTimersByTimeAsync(20000);
        });

        expect(getUpdateState).toHaveBeenCalledTimes(callsAtUnmount);
    });
});

describe("useUpdateWatcher: aggiornamento programmato", () => {
    it("espone l'orario programmato per il banner e lo toglie quando sparisce", async () => {
        getUpdateState.mockResolvedValue({ state: "idle", scheduledAt: "2026-11-14T02:00:00.000Z" });
        await renderWatcher();

        expect(screen.getByTestId("scheduled-at")).toHaveTextContent("2026-11-14T02:00:00.000Z");

        getUpdateState.mockResolvedValue({ state: "idle", scheduledAt: null });
        await nextPoll();

        expect(screen.getByTestId("scheduled-at")).toHaveTextContent("nessuna");
    });

    it("senza programmazione nello stato non c'e' niente da annunciare", async () => {
        getUpdateState.mockResolvedValue({ state: "idle" });
        await renderWatcher();

        expect(screen.getByTestId("scheduled-at")).toHaveTextContent("nessuna");
    });

    it("tiene l'ultimo orario noto se il backend non risponde", async () => {
        getUpdateState.mockResolvedValue({ state: "idle", scheduledAt: "2026-11-14T02:00:00.000Z" });
        await renderWatcher();

        getUpdateState.mockRejectedValue(new Error("Network Error"));
        await nextPoll();

        expect(screen.getByTestId("scheduled-at")).toHaveTextContent("2026-11-14T02:00:00.000Z");
    });

    it("lascia il blocco a schermo e il reload com'erano durante l'aggiornamento", async () => {
        getUpdateState.mockResolvedValue({ state: "running", scheduledAt: null });
        await renderWatcher();
        expect(screen.getByRole("alertdialog")).toHaveTextContent("Aggiornamento in corso...");

        getUpdateState.mockResolvedValue({ state: "success", scheduledAt: null });
        await nextPoll();

        expect(reload).toHaveBeenCalledTimes(1);
    });
});
