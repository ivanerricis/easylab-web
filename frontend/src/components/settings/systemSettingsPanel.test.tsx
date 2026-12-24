import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    getSystemStatus: vi.fn(),
    listJobs: vi.fn(),
    getPurchaseRetention: vi.fn(),
    updatePurchaseRetention: vi.fn(),
    getLogRetention: vi.fn(),
    updateLogRetention: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    const forwarded = Object.fromEntries(
        Object.keys(api).map((name) => [
            name,
            (...args: unknown[]) => (api[name as keyof typeof api] as (...a: unknown[]) => unknown)(...args),
        ])
    );
    return { ...errors, ...forwarded };
});

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock("sonner", () => ({ toast }));

import SystemSettingsPanel from "./systemSettingsPanel";
import { renderWithProviders } from "@/test/render";

const GiB = 1024 * 1024 * 1024;
const diskLabel = "Disco del server (dati e backup)";

const status = {
    disks: [
        { key: "data", label: diskLabel, totalBytes: 100 * GiB, usedBytes: 40 * GiB, freeBytes: 60 * GiB, low: false },
    ],
    databaseSizeBytes: 5 * 1024 * 1024,
    signedContracts: { count: 3, totalBytes: 2 * 1024 * 1024 },
    checkedAt: "2026-10-16T08:00:00.000Z",
};

beforeEach(() => {
    vi.clearAllMocks();
    api.getSystemStatus.mockResolvedValue(status);
    api.listJobs.mockResolvedValue([]);
    api.getPurchaseRetention.mockResolvedValue({ historyDays: 90 });
    api.updatePurchaseRetention.mockImplementation(async (historyDays: number) => ({ historyDays }));
    api.getLogRetention.mockResolvedValue({ maxDays: 7 });
    api.updateLogRetention.mockImplementation(async (maxDays: number) => ({ maxDays }));
});

describe("SystemSettingsPanel", () => {
    it("elenca gli automatismi con l'esito dell'ultimo giro e l'errore", async () => {
        api.listJobs.mockResolvedValue([
            {
                key: "sessions",
                label: "Pulizia delle sessioni scadute",
                schedule: "Ogni ora",
                status: "success",
                lastRunAt: "2026-12-24T10:00:00.000Z",
                lastSuccessAt: "2026-12-24T10:00:00.000Z",
                nextRunAt: null,
                error: null,
            },
            {
                key: "backup-nas",
                label: "Copia dei backup sul NAS",
                schedule: "Dopo ogni backup",
                status: "failed",
                lastRunAt: "2026-12-24T02:00:00.000Z",
                lastSuccessAt: null,
                nextRunAt: null,
                error: "NAS spento",
            },
        ]);
        renderWithProviders(<SystemSettingsPanel />);

        const sessions = (await screen.findByText("Pulizia delle sessioni scadute")).closest("li");
        expect(sessions).toHaveTextContent(/Ogni ora · ultimo: 24\/12\/2026/);
        expect(sessions).toHaveTextContent("Riuscito");
        expect(screen.getByText("Copia dei backup sul NAS").closest("li")).toHaveTextContent(/Fallito/);
        expect(screen.getByText("NAS spento")).toBeInTheDocument();
    });

    it("mostra disco, database e ultimo controllo", async () => {
        renderWithProviders(<SystemSettingsPanel />);

        expect(await screen.findByText(diskLabel)).toBeInTheDocument();
        expect(screen.getByText("40 GB usati su 100 GB (40%)")).toBeInTheDocument();
        expect(screen.getByText("5 MB")).toBeInTheDocument();
        expect(screen.getByText("2 MB · 3 PDF")).toBeInTheDocument();
        expect(screen.getByText(/Ultimo controllo:/)).toBeInTheDocument();
        expect(screen.queryByText(/Libera spazio o sposta i backup/)).not.toBeInTheDocument();
    });

    it("la barra mostra la percentuale usata", async () => {
        renderWithProviders(<SystemSettingsPanel />);

        const bar = await screen.findByRole("progressbar", { name: `Spazio usato su ${diskLabel}` });
        expect(bar).toHaveAttribute("aria-valuenow", "40");
        expect(bar).toHaveAttribute("aria-valuemin", "0");
        expect(bar).toHaveAttribute("aria-valuemax", "100");
    });

    it("con un disco in esaurimento mostra l'avviso", async () => {
        api.getSystemStatus.mockResolvedValue({
            ...status,
            disks: [{ ...status.disks[0], usedBytes: 98 * GiB, freeBytes: 1 * GiB, low: true }],
        });
        renderWithProviders(<SystemSettingsPanel />);

        expect(await screen.findByText(/Libera spazio o sposta i backup/)).toBeInTheDocument();
        expect(screen.getByText("Spazio in esaurimento")).toBeInTheDocument();
    });

    it('scrive "Non disponibile" se la dimensione del database è nulla', async () => {
        api.getSystemStatus.mockResolvedValue({ ...status, databaseSizeBytes: null });
        renderWithProviders(<SystemSettingsPanel />);

        expect(await screen.findByText("Non disponibile")).toBeInTheDocument();
    });

    it("senza dischi lo dice", async () => {
        api.getSystemStatus.mockResolvedValue({ ...status, disks: [] });
        renderWithProviders(<SystemSettingsPanel />);

        expect(await screen.findByText("Spazio su disco non disponibile su questo server.")).toBeInTheDocument();
        expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    });

    it("se la chiamata fallisce mostra un errore", async () => {
        api.getSystemStatus.mockRejectedValue(new Error("boom"));
        renderWithProviders(<SystemSettingsPanel />);

        await waitFor(() => expect(toast.error).toHaveBeenCalled());
    });

    it("se la lettura fallisce mostra l'errore con «Riprova», e riprovando carica i dati", async () => {
        api.getSystemStatus.mockRejectedValueOnce(new Error("boom"));
        renderWithProviders(<SystemSettingsPanel />);

        expect(await screen.findByText("Impossibile caricare lo stato del sistema.")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Riprova" }));

        expect(await screen.findByText(diskLabel)).toBeInTheDocument();
        expect(screen.queryByText("Impossibile caricare lo stato del sistema.")).not.toBeInTheDocument();
    });

    it("il pulsante aggiorna ricarica lo stato", async () => {
        renderWithProviders(<SystemSettingsPanel />);
        await screen.findByText(diskLabel);
        expect(api.getSystemStatus).toHaveBeenCalledTimes(1);

        await userEvent.click(screen.getByRole("button", { name: "Aggiorna stato del sistema" }));

        await waitFor(() => expect(api.getSystemStatus).toHaveBeenCalledTimes(2));
    });

    it("mostra i giorni di storico di «Da acquistare» e li salva", async () => {
        renderWithProviders(<SystemSettingsPanel />);

        const field = await screen.findByLabelText("Storico «Da acquistare»");
        await waitFor(() => expect(field).toHaveValue(90));

        await userEvent.clear(field);
        await userEvent.type(field, "30");
        await userEvent.click(screen.getByRole("button", { name: "Salva: Storico «Da acquistare»" }));

        await waitFor(() => expect(api.updatePurchaseRetention).toHaveBeenCalledWith(30));
        expect(toast.success).toHaveBeenCalledWith("Conservazione dello storico aggiornata");
    });

    it.each(["0", "366"])("non salva un valore fuori da 1-365 (%s)", async (value) => {
        renderWithProviders(<SystemSettingsPanel />);

        const field = await screen.findByLabelText("Storico «Da acquistare»");
        await waitFor(() => expect(field).toHaveValue(90));

        await userEvent.clear(field);
        await userEvent.type(field, value);

        expect(screen.getByRole("button", { name: "Salva: Storico «Da acquistare»" })).toBeDisabled();
    });

    it("sotto ogni campo scrive l'intervallo ammesso, e un valore fuori intervallo dà un errore", async () => {
        renderWithProviders(<SystemSettingsPanel />);

        const field = await screen.findByLabelText("Storico «Da acquistare»");
        await waitFor(() => expect(field).toHaveValue(90));
        expect(field).toHaveAccessibleDescription("Da 1 a 365 giorni");
        expect(screen.getByLabelText("Log delle azioni")).toHaveAccessibleDescription("Da 1 a 90 giorni");

        await userEvent.clear(field);
        await userEvent.type(field, "366");

        expect(field).toBeInvalid();
        expect(field).toHaveAccessibleDescription(/Inserisci un numero intero da 1 a 365 giorni/);
        expect(screen.getByRole("alert")).toHaveTextContent("Inserisci un numero intero da 1 a 365 giorni");
    });

    it("si può svuotare il campo senza che compaia 0", async () => {
        renderWithProviders(<SystemSettingsPanel />);

        const field = await screen.findByLabelText("Storico «Da acquistare»");
        await waitFor(() => expect(field).toHaveValue(90));

        await userEvent.clear(field);

        expect(field).toHaveDisplayValue("");
        expect(screen.getByRole("button", { name: "Salva: Storico «Da acquistare»" })).toBeDisabled();
        // Vuoto non è ancora un errore: l'intervallo è già scritto sotto.
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("se il caricamento fallisce mostra «Riprova» al posto del campo, e riprovando lo carica", async () => {
        api.getPurchaseRetention.mockRejectedValueOnce(new Error("boom"));
        renderWithProviders(<SystemSettingsPanel />);

        expect(await screen.findByText(/Impossibile caricare la conservazione dello storico/)).toBeInTheDocument();
        expect(screen.queryByLabelText("Storico «Da acquistare»")).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Riprova" }));

        const field = await screen.findByLabelText("Storico «Da acquistare»");
        await waitFor(() => expect(field).toHaveValue(90));
    });

    it("nella stessa card mostra i giorni dei log e li salva", async () => {
        renderWithProviders(<SystemSettingsPanel />);

        const field = await screen.findByLabelText("Log delle azioni");
        await waitFor(() => expect(field).toHaveValue(7));

        await userEvent.clear(field);
        await userEvent.type(field, "30");
        await userEvent.click(screen.getByRole("button", { name: "Salva: Log delle azioni" }));

        await waitFor(() => expect(api.updateLogRetention).toHaveBeenCalledWith(30));
        expect(toast.success).toHaveBeenCalledWith("Conservazione log aggiornata");
    });

    it("non salva i giorni dei log fuori da 1-90", async () => {
        renderWithProviders(<SystemSettingsPanel />);

        const field = await screen.findByLabelText("Log delle azioni");
        await waitFor(() => expect(field).toHaveValue(7));

        await userEvent.clear(field);
        await userEvent.type(field, "91");

        expect(screen.getByRole("button", { name: "Salva: Log delle azioni" })).toBeDisabled();
        expect(api.updateLogRetention).not.toHaveBeenCalled();
    });
});
