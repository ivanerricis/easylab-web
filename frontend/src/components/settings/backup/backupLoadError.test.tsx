import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    getBackupSettings: vi.fn(),
    listBackupDumps: vi.fn(),
    getCustomerFilesNasStatus: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    const forwarded = Object.fromEntries(
        Object.keys(api).map((name) => [
            name,
            (...args: unknown[]) => (api[name as keyof typeof api] as (...a: unknown[]) => unknown)(...args),
        ])
    );
    return { ...errors, ...forwarded, getBackupDumpDownloadUrl: (name: string) => `/download/${name}` };
});

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import BackupSettingsPanel from "@/components/settings/backupSettingsPanel";
import { renderWithProviders } from "@/test/render";

const settings = {
    autoEnabled: true,
    frequencyDays: 1,
    runAt: "21:00",
    scheduleMode: "days" as const,
    weekdays: [1, 2, 3, 4, 5, 6],
    intervalHours: 2,
    windowStart: "08:00",
    windowEnd: "20:00",
    outputDir: "backups",
    maxBackupsToKeep: 14,
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "idle",
    lastRunOrigin: null,
    lastError: null,
    lastDumpPath: null,
    notifyEmailOnFailure: false,
    emailConfigured: false,
    smbEnabled: false,
    smbHost: "",
    smbShare: "",
    smbPath: "",
    smbDomain: "",
    smbPort: 445,
    smbUsername: "",
    smbPasswordSet: false,
    smbLastRunAt: null,
    smbLastStatus: "idle",
    smbLastError: null,
    lastRestoreAt: null,
    lastRestoreStatus: "idle",
    lastRestoreError: null,
    lastRestoreFileName: null,
    restoreSecretsToReconfigure: [],
};

/** La card dei file dei clienti ha la sua lettura: qui riesce, il test riguarda le impostazioni. */
const nasStatus = {
    nasEnabled: false,
    active: 0,
    copied: 0,
    pending: 0,
    activeBytes: 0,
    pendingBytes: 0,
    missingOnDisk: 0,
    activity: null,
    lastSync: null,
    lastRecover: null,
    purgeAfterDays: 30,
};

const renderPanel = () =>
    renderWithProviders(
        <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false }}>
            <BackupSettingsPanel />
        </AuthProviderContext.Provider>
    );

beforeEach(() => {
    vi.clearAllMocks();
    api.listBackupDumps.mockResolvedValue([]);
    api.getCustomerFilesNasStatus.mockResolvedValue(nasStatus);
});

describe("BackupSettingsPanel: lettura delle impostazioni fallita", () => {
    /** I valori di partenza ("Mai eseguito", "Nessun backup eseguito") sembravano dati veri. */
    it("al posto di Stato e Ripristino mostra l'errore con «Riprova», non i valori di partenza", async () => {
        api.getBackupSettings.mockRejectedValueOnce(new Error("boom")).mockResolvedValue(settings);
        renderPanel();

        expect(await screen.findByText("Impossibile caricare lo stato del backup.")).toBeInTheDocument();
        expect(screen.queryByText("Nessun backup eseguito finora")).not.toBeInTheDocument();
        expect(screen.queryByText("Mai eseguito")).not.toBeInTheDocument();

        // "Esegui backup adesso" userebbe il NAS e le fasi del modulo di partenza.
        expect(screen.getByRole("button", { name: "Esegui backup adesso" })).toBeDisabled();

        // La card Ripristino è chiusa di serie: si apre per vedere l'ultimo ripristino.
        await userEvent.click(screen.getByRole("button", { name: "Apri" }));
        expect(await screen.findByText("Impossibile caricare lo stato del ripristino.")).toBeInTheDocument();
        expect(screen.queryByText("Ultimo ripristino")).not.toBeInTheDocument();

        await userEvent.click(screen.getAllByRole("button", { name: "Riprova" })[0]);

        expect(await screen.findByText("Nessun backup eseguito finora")).toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole("button", { name: "Esegui backup adesso" })).toBeEnabled());
        expect(screen.queryByText(/Impossibile caricare lo stato/)).not.toBeInTheDocument();
    });
});
