import { act, renderHook, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

const api = vi.hoisted(() => ({
    getBackupSettings: vi.fn(),
    listBackupDumps: vi.fn(),
    updateBackupSettings: vi.fn(),
    runBackupNow: vi.fn(),
    getBackupRun: vi.fn(),
    startRestoreTest: vi.fn(),
    getRestoreTestRun: vi.fn(),
    testSmbConnection: vi.fn(),
    restoreBackupFromExisting: vi.fn(),
    restoreBackupFromUpload: vi.fn(),
    getBackupKey: vi.fn(),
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

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));

vi.mock("sonner", () => ({ toast }));

import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import { BusyGuardProvider } from "@/components/busy-guard-provider";
import { useBackupPanel } from "./useBackupPanel";

const logout = vi.fn();

const wrapper = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
        <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, logout }}>
            <BusyGuardProvider>{children}</BusyGuardProvider>
        </AuthProviderContext.Provider>
    </MemoryRouter>
);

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
    nextRunAt: "2026-09-11T19:00:00.000Z",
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

const renderPanel = async () => {
    const hook = renderHook(() => useBackupPanel(), { wrapper });
    await waitFor(() => {
        expect(hook.result.current.isLoading).toBe(false);
        expect(hook.result.current.isLoadingDumps).toBe(false);
    });
    return hook;
};

type Panel = ReturnType<typeof useBackupPanel>;

/** Un dump lanciato a mano, come lo restituisce il server (services/backupRun.ts). */
const backupRun = (overrides: object = {}) => ({
    id: 1,
    status: "running",
    phase: "export",
    smbEnabled: false,
    startedAt: "2026-09-11T10:00:00.000Z",
    finishedAt: null,
    message: null,
    error: null,
    smbStatus: null,
    dumpFileName: null,
    dumpSizeBytes: null,
    ...overrides,
});

const edit = (result: { current: Panel }, values: Partial<Panel["formValues"]>) => {
    act(() => {
        result.current.setFormValues((prev) => ({ ...prev, ...values }));
    });
};

const save = async (result: { current: Panel }) => {
    await act(async () => {
        await result.current.handleSave();
    });
};

beforeEach(() => {
    vi.clearAllMocks();
    api.getBackupSettings.mockResolvedValue(settings);
    api.listBackupDumps.mockResolvedValue([
        { fileName: "db-backup-1.tar.gz", sizeBytes: 1000, createdAt: "2026-09-10T21:00:00.000Z" },
        { fileName: "db-backup-2.tar.gz", sizeBytes: 2500, createdAt: "2026-09-09T21:00:00.000Z" },
    ]);
    api.updateBackupSettings.mockImplementation(async (payload: object) => ({ ...settings, ...payload }));
});

describe("useBackupPanel: caricamento e modifiche", () => {
    it("carica impostazioni e dump, e somma la dimensione dei dump", async () => {
        const { result } = await renderPanel();

        expect(result.current.formValues.runAt).toBe("21:00");
        expect(result.current.dumpFiles).toHaveLength(2);
        expect(result.current.totalDumpsSize).toBe(3500);
        expect(result.current.isDirty).toBe(false);
    });

    it("segna il form come modificato, anche solo per una password scritta", async () => {
        const { result } = await renderPanel();

        edit(result, { smbPassword: "segreta" });

        expect(result.current.isDirty).toBe(true);
    });

    it("segnala il caricamento non riuscito", async () => {
        api.getBackupSettings.mockRejectedValue(new Error("Accesso negato"));

        await renderPanel();

        expect(toast.error).toHaveBeenCalledWith("Accesso negato");
    });
});

describe("useBackupPanel: salvataggio", () => {
    /** Ogni errore va sotto il suo campo, non in un toast: vedi `FieldError`. */
    it.each([
        [{ frequencyDays: 0 }, { frequencyDays: "La frequenza deve essere un numero intero positivo" }],
        [{ frequencyDays: 1.5 }, { frequencyDays: "La frequenza deve essere un numero intero positivo" }],
        [{ runAt: "24:00" }, { runAt: "L'orario deve essere nel formato HH:mm" }],
        [{ runAt: "9:00" }, { runAt: "L'orario deve essere nel formato HH:mm" }],
        // In modalità a ore si controllano i campi delle ore.
        [{ scheduleMode: "hours" as const, weekdays: [] }, { weekdays: "Scegli almeno un giorno" }],
        [
            { scheduleMode: "hours" as const, intervalHours: 13 },
            { intervalHours: "Scegli un intervallo tra 1 e 12 ore" },
        ],
        [
            { scheduleMode: "hours" as const, windowStart: "18:00", windowEnd: "08:00" },
            { windowEnd: "Deve venire dopo l'orario di inizio" },
        ],
        [
            { scheduleMode: "hours" as const, windowStart: "8" },
            { windowStart: "L'orario deve essere nel formato HH:mm" },
        ],
        [
            { maxBackupsToKeep: 0 },
            { maxBackupsToKeep: "Il numero di backup da mantenere deve essere un numero intero positivo" },
        ],
        [
            { notifyEmailOnFailure: true },
            {
                notifyEmailOnFailure: "Configura prima l'invio email nelle impostazioni per attivare questo avviso",
            },
        ],
        [
            { smbEnabled: true, smbHost: "nas" },
            {
                smbShare: "Specifica il nome della condivisione",
                smbUsername: "Specifica l'utente del NAS",
                smbPassword: "Specifica una password per la connessione al NAS",
            },
        ],
        [
            { smbEnabled: true, smbHost: "nas", smbShare: "backup", smbUsername: "admin" },
            { smbPassword: "Specifica una password per la connessione al NAS" },
        ],
        [
            {
                smbEnabled: true,
                smbHost: "nas",
                smbShare: "backup",
                smbUsername: "admin",
                smbPassword: "x",
                smbPort: 70000,
            },
            { smbPort: "La porta SMB deve essere un numero valido" },
        ],
    ])("rifiuta %j", async (values, errors) => {
        const { result } = await renderPanel();

        edit(result, values);
        await save(result);

        expect(result.current.errors).toEqual(errors);
        expect(toast.error).not.toHaveBeenCalled();
        expect(api.updateBackupSettings).not.toHaveBeenCalled();
    });

    it("toglie l'errore del campo appena lo si modifica, e quelli del NAS spegnendo la copia", async () => {
        const { result } = await renderPanel();

        edit(result, { smbEnabled: true, frequencyDays: 0 });
        await save(result);
        expect(Object.keys(result.current.errors)).toEqual([
            "frequencyDays",
            "smbHost",
            "smbShare",
            "smbUsername",
            "smbPassword",
        ]);

        act(() => {
            result.current.changeFormValues({ smbHost: "nas" });
        });
        expect(result.current.errors.smbHost).toBeUndefined();
        expect(result.current.errors.smbShare).toBeDefined();

        act(() => {
            result.current.changeFormValues({ smbEnabled: false });
        });
        expect(result.current.errors).toEqual({ frequencyDays: "La frequenza deve essere un numero intero positivo" });
    });

    /** La password del NAS non torna mai dal server: se è già salvata, non va richiesta di nuovo. */
    it("non chiede di nuovo la password del NAS se è già salvata", async () => {
        api.getBackupSettings.mockResolvedValue({
            ...settings,
            smbEnabled: true,
            smbHost: "nas",
            smbShare: "backup",
            smbUsername: "admin",
            smbPasswordSet: true,
        });
        const { result } = await renderPanel();

        edit(result, { maxBackupsToKeep: 30 });
        await save(result);

        expect(api.updateBackupSettings).toHaveBeenCalledWith(
            expect.objectContaining({ smbPassword: "", maxBackupsToKeep: 30 })
        );
    });

    it("salva i campi ripuliti e dimentica la password scritta", async () => {
        const { result } = await renderPanel();

        edit(result, {
            smbEnabled: true,
            smbHost: " nas.local ",
            smbShare: " backup ",
            smbUsername: " admin ",
            smbPassword: "segreta",
        });
        await save(result);

        expect(api.updateBackupSettings).toHaveBeenCalledWith(
            expect.objectContaining({
                smbHost: "nas.local",
                smbShare: "backup",
                smbUsername: "admin",
                smbPassword: "segreta",
            })
        );
        // La cartella è quella del compose: il server non la fa scegliere, il form non la manda.
        expect(api.updateBackupSettings.mock.calls[0][0]).not.toHaveProperty("outputDir");
        expect(result.current.outputDir).toBe("backups");
        expect(toast.success).toHaveBeenCalledWith("Impostazioni backup salvate");
        expect(result.current.formValues.smbPassword).toBe("");
        // Salvato, il form torna pulito.
        expect(result.current.isDirty).toBe(false);
    });
});

describe("useBackupPanel: NAS e backup manuale", () => {
    it("per il test di connessione pretende la password scritta", async () => {
        const { result } = await renderPanel();

        edit(result, { smbHost: "nas", smbShare: "backup", smbUsername: "admin" });
        await act(async () => {
            await result.current.handleTestSmbConnection();
        });
        expect(result.current.errors).toEqual({ smbPassword: "Per testare la connessione scrivi la password" });
        expect(api.testSmbConnection).not.toHaveBeenCalled();

        api.testSmbConnection.mockResolvedValue({ message: "Connessione riuscita" });
        edit(result, { smbPassword: " segreta " });
        await act(async () => {
            await result.current.handleTestSmbConnection();
        });

        expect(api.testSmbConnection).toHaveBeenCalledWith({
            host: "nas",
            share: "backup",
            path: "",
            domain: "",
            port: 445,
            username: "admin",
            password: "segreta",
        });
        expect(toast.success).toHaveBeenCalledWith("Connessione riuscita");
    });

    it("durante il backup segue le fasi del server, poi mostra l'esito e ricarica i dump", async () => {
        // Il server risponde subito con il dump in corso; la pagina legge poi la fase.
        api.runBackupNow.mockResolvedValue(backupRun());
        api.getBackupRun.mockResolvedValue(
            backupRun({ status: "success", phase: "cleanup", message: "Dump completato", dumpSizeBytes: 2048 })
        );
        api.getBackupSettings.mockResolvedValueOnce(settings);
        const { result } = await renderPanel();
        api.getBackupSettings.mockResolvedValue({ ...settings, lastRunStatus: "success" });

        let running!: Promise<void>;
        act(() => {
            running = result.current.handleRunBackup();
        });

        const overlay = await screen.findByRole("alertdialog");
        expect(overlay).toHaveTextContent("Backup in corso...");
        expect(overlay).toHaveTextContent("Esportazione del database");

        await act(async () => {
            await running;
        });

        // L'esito resta nella finestra, con un riepilogo e il pulsante per chiuderla.
        expect(screen.getByRole("alertdialog")).toHaveTextContent("Backup completato");
        expect(screen.getByRole("alertdialog")).toHaveTextContent("2 KB");
        expect(result.current.lastRunStatus).toBe("success");
        await waitFor(() => {
            expect(api.listBackupDumps).toHaveBeenCalledTimes(2);
        });

        act(() => {
            screen.getByRole("button", { name: "Chiudi" }).click();
        });
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    /** Il dump locale è riuscito ma la copia sul NAS no: è un avviso, non un successo pieno. */
    it("avvisa quando la copia sul NAS non riesce", async () => {
        api.runBackupNow.mockResolvedValue(
            backupRun({
                status: "success",
                smbEnabled: true,
                smbStatus: "failed",
                message: "Dump creato, copia sul NAS non riuscita",
            })
        );
        const { result } = await renderPanel();

        await act(async () => {
            await result.current.handleRunBackup();
        });

        const overlay = screen.getByRole("alertdialog");
        expect(overlay).toHaveTextContent("Copia sul NAS non riuscita");
        expect(overlay).toHaveTextContent("Il dump è comunque salvato sul server");
        expect(overlay).not.toHaveTextContent("Backup completato");
    });

    it("scarica un dump dal suo indirizzo", async () => {
        const assign = vi.fn();
        Object.defineProperty(window, "location", { value: { ...window.location, assign }, configurable: true });
        const { result } = await renderPanel();

        result.current.handleDownloadDump("db-backup-1.tar.gz");

        expect(assign).toHaveBeenCalledWith("/download/db-backup-1.tar.gz");
    });
});

describe("useBackupPanel: ripristino", () => {
    const restoreResult = { ...settings, lastRestoreStatus: "success", message: "Ripristino completato" };

    /**
     * Dopo il ripristino la sessione in uso non corrisponde più al database: si torna al login
     * senza "provenienza", così dopo l'accesso non si atterra di nuovo qui.
     */
    it("ripristina da un dump esistente e costringe a un nuovo accesso", async () => {
        api.restoreBackupFromExisting.mockResolvedValue(restoreResult);
        logout.mockResolvedValue(undefined);
        const { result } = await renderPanel();

        act(() => {
            result.current.setResetSchemaOnRestore(true);
            result.current.openRestoreConfirm({ type: "existing", fileName: "db-backup-1.tar.gz" });
            result.current.setRestorePassword("segreta");
        });
        await act(async () => {
            await result.current.handleConfirmRestore();
        });

        expect(api.restoreBackupFromExisting).toHaveBeenCalledWith(
            "db-backup-1.tar.gz",
            true,
            "segreta",
            undefined,
            false
        );
        expect(result.current.restorePassword).toBe("");
        expect(toast.success).toHaveBeenCalledWith("Ripristino completato");
        expect(navigate).toHaveBeenCalledWith("/login", { replace: true });
        expect(logout).toHaveBeenCalled();
        expect(result.current.pendingRestore).toBeNull();
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    /** La chiave di backup incollata (ripristino su un server diverso) va passata solo se compilata. */
    it("passa la chiave di backup incollata solo quando è stata scritta", async () => {
        api.restoreBackupFromExisting.mockResolvedValue(restoreResult);
        logout.mockResolvedValue(undefined);
        const { result } = await renderPanel();

        act(() => {
            result.current.openRestoreConfirm({ type: "existing", fileName: "db-backup-1.tar.gz" });
            result.current.setRestorePassword("segreta");
            result.current.setRestoreBackupKeyInput(`  ${"ab".repeat(32)}  `);
        });
        await act(async () => {
            await result.current.handleConfirmRestore();
        });

        expect(api.restoreBackupFromExisting).toHaveBeenCalledWith(
            "db-backup-1.tar.gz",
            false,
            "segreta",
            "ab".repeat(32),
            false
        );
    });

    it("dimentica la chiave di backup incollata e la password quando si riapre la conferma", async () => {
        const { result } = await renderPanel();

        act(() => {
            result.current.openRestoreConfirm({ type: "existing", fileName: "db-backup-1.tar.gz" });
            result.current.setRestoreBackupKeyInput("ab".repeat(32));
            result.current.setRestorePassword("segreta");
        });
        act(() => {
            result.current.closeRestoreConfirm();
        });
        act(() => {
            result.current.openRestoreConfirm({ type: "existing", fileName: "db-backup-2.tar.gz" });
        });

        expect(result.current.restoreBackupKeyInput).toBe("");
        expect(result.current.restorePassword).toBe("");
    });

    it("ripristina da un file caricato, anche se il logout fallisce", async () => {
        api.restoreBackupFromUpload.mockResolvedValue(restoreResult);
        logout.mockRejectedValue(new Error("sessione già inesistente"));
        const file = new File(["dump"], "backup.tar.gz");
        const { result } = await renderPanel();

        act(() => {
            result.current.openRestoreConfirm({ type: "upload", file });
            result.current.setRestorePassword("segreta");
        });
        await act(async () => {
            await result.current.handleConfirmRestore();
        });

        expect(api.restoreBackupFromUpload).toHaveBeenCalledWith(file, false, "segreta", undefined, false);
        expect(navigate).toHaveBeenCalledWith("/login", { replace: true });
    });

    it("avvisa dei segreti da reinserire dopo il ripristino", async () => {
        api.restoreBackupFromExisting.mockResolvedValue({
            ...restoreResult,
            restoreSecretsToReconfigure: ["Password SMTP"],
            message: "Ripristino completato: reinserisci la password SMTP",
        });
        logout.mockResolvedValue(undefined);
        const { result } = await renderPanel();

        act(() => {
            result.current.openRestoreConfirm({ type: "existing", fileName: "db-backup-1.tar.gz" });
        });
        await act(async () => {
            await result.current.handleConfirmRestore();
        });

        expect(toast.warning).toHaveBeenCalledWith("Ripristino completato: reinserisci la password SMTP");
        expect(result.current.secretsToReconfigure).toEqual(["Password SMTP"]);
    });

    it("se il ripristino fallisce resta nella pagina e mostra l'errore nella finestra", async () => {
        api.restoreBackupFromExisting.mockRejectedValue(new Error("Archivio non valido"));
        const { result } = await renderPanel();

        act(() => {
            result.current.openRestoreConfirm({ type: "existing", fileName: "db-backup-1.tar.gz" });
        });
        await act(async () => {
            await result.current.handleConfirmRestore();
        });

        // L'errore resta nella finestra finché non si chiude.
        expect(screen.getByRole("alertdialog")).toHaveTextContent("Ripristino non riuscito");
        expect(screen.getByRole("alertdialog")).toHaveTextContent("Archivio non valido");
        expect(navigate).not.toHaveBeenCalled();
        expect(logout).not.toHaveBeenCalled();
        expect(result.current.isRestoring).toBe(false);

        act(() => {
            screen.getByRole("button", { name: "Chiudi" }).click();
        });
        expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    });

    it("non si lascia chiudere la conferma a ripristino in corso", async () => {
        let finishRestore!: (value: unknown) => void;
        api.restoreBackupFromExisting.mockReturnValue(new Promise((resolve) => (finishRestore = resolve)));
        logout.mockResolvedValue(undefined);
        const { result } = await renderPanel();

        act(() => {
            result.current.openRestoreConfirm({ type: "existing", fileName: "db-backup-1.tar.gz" });
        });
        let restoring!: Promise<void>;
        act(() => {
            restoring = result.current.handleConfirmRestore();
        });
        act(() => {
            result.current.closeRestoreConfirm();
        });

        expect(result.current.pendingRestore).not.toBeNull();

        await act(async () => {
            finishRestore(restoreResult);
            await restoring;
        });
    });
});

describe("useBackupPanel: chiave di backup", () => {
    it("non la carica finché non viene richiesta esplicitamente", async () => {
        const { result } = await renderPanel();

        expect(result.current.backupKey).toBeNull();
        expect(api.getBackupKey).not.toHaveBeenCalled();
    });

    it("chiede di nuovo la password prima di mostrarla", async () => {
        const { result } = await renderPanel();

        act(() => {
            result.current.openBackupKeyDialog();
        });

        expect(result.current.isBackupKeyDialogOpen).toBe(true);

        await act(async () => {
            await result.current.handleRevealBackupKey();
        });

        expect(api.getBackupKey).not.toHaveBeenCalled();
    });

    it("la mostra dopo aver confermato la password, e non la richiede una seconda volta", async () => {
        api.getBackupKey.mockResolvedValue({ key: "ab".repeat(32) });
        const { result } = await renderPanel();

        act(() => {
            result.current.openBackupKeyDialog();
            result.current.setBackupKeyPassword("segreta");
        });

        await act(async () => {
            await result.current.handleRevealBackupKey();
        });

        expect(api.getBackupKey).toHaveBeenCalledWith("segreta");
        expect(result.current.backupKey).toBe("ab".repeat(32));
        expect(result.current.isBackupKeyDialogOpen).toBe(false);

        await act(async () => {
            await result.current.handleRevealBackupKey();
        });

        expect(api.getBackupKey).toHaveBeenCalledTimes(1);
    });

    it("segnala l'errore se la password è sbagliata, senza chiudere il dialogo", async () => {
        api.getBackupKey.mockRejectedValue(new Error("Password errata"));
        const { result } = await renderPanel();

        act(() => {
            result.current.openBackupKeyDialog();
            result.current.setBackupKeyPassword("sbagliata");
        });

        await act(async () => {
            await result.current.handleRevealBackupKey();
        });

        expect(toast.error).toHaveBeenCalledWith("Password errata");
        expect(result.current.backupKey).toBeNull();
        expect(result.current.isBackupKeyDialogOpen).toBe(true);
    });
});

describe("useBackupPanel: casi limite", () => {
    it("se l'elenco dei dump non si carica lo dice, e il pannello resta usabile", async () => {
        api.listBackupDumps.mockRejectedValue(new Error("Cartella dei backup non leggibile"));
        const { result } = await renderPanel();

        expect(toast.error).toHaveBeenCalledWith("Cartella dei backup non leggibile");
        expect(result.current.dumpFiles).toEqual([]);
        expect(result.current.totalDumpsSize).toBe(0);
    });

    it("per il test di connessione elenca host, condivisione e utente mancanti, con la frase di quel contesto", async () => {
        const { result } = await renderPanel();

        edit(result, { smbPassword: "segreta" });
        await act(async () => {
            await result.current.handleTestSmbConnection();
        });

        expect(result.current.errors).toEqual({
            smbHost: "Per testare la connessione specifica l'host del NAS",
            smbShare: "Per testare la connessione specifica il nome della condivisione",
            smbUsername: "Per testare la connessione specifica l'utente del NAS",
        });
        expect(api.testSmbConnection).not.toHaveBeenCalled();
    });

    it("se la prova di connessione fallisce lo dice e si può riprovare", async () => {
        api.testSmbConnection.mockRejectedValueOnce(new Error("Accesso negato dal NAS"));
        api.testSmbConnection.mockResolvedValue({ message: "Connessione riuscita" });
        const { result } = await renderPanel();

        edit(result, { smbHost: "nas", smbShare: "backup", smbUsername: "admin", smbPassword: "segreta" });
        await act(async () => {
            await result.current.handleTestSmbConnection();
        });

        expect(toast.error).toHaveBeenCalledWith("Accesso negato dal NAS");
        expect(result.current.isTestingSmb).toBe(false);

        await act(async () => {
            await result.current.handleTestSmbConnection();
        });
        expect(toast.success).toHaveBeenCalledWith("Connessione riuscita");
    });

    it("se il backup non parte lo dice nella finestra e non ricarica i dump", async () => {
        api.runBackupNow.mockRejectedValue(new Error("Spazio su disco esaurito"));
        const { result } = await renderPanel();

        await act(async () => {
            await result.current.handleRunBackup();
        });

        expect(screen.getByRole("alertdialog")).toHaveTextContent("Impossibile avviare il backup");
        expect(screen.getByRole("alertdialog")).toHaveTextContent("Spazio su disco esaurito");
        expect(result.current.isRunningBackup).toBe(false);
        expect(api.listBackupDumps).toHaveBeenCalledTimes(1);
    });

    it("con la copia sul NAS accesa ne mostra la fase, e un secondo clic non rilancia il backup", async () => {
        let finishBackup!: (value: unknown) => void;
        api.runBackupNow.mockReturnValue(new Promise((resolve) => (finishBackup = resolve)));
        const { result } = await renderPanel();

        edit(result, { smbEnabled: true });
        let running!: Promise<void>;
        act(() => {
            running = result.current.handleRunBackup();
        });

        expect(await screen.findByRole("alertdialog")).toHaveTextContent("Copia sul NAS");

        await act(async () => {
            await result.current.handleRunBackup();
        });
        expect(api.runBackupNow).toHaveBeenCalledTimes(1);

        await act(async () => {
            finishBackup(backupRun({ status: "success", smbEnabled: true, smbStatus: "success" }));
            await running;
        });
        expect(screen.getByRole("alertdialog")).toHaveTextContent("copiato sul NAS");
    });

    it("se il server perde il dump in corso (riavvio) lo dice", async () => {
        api.runBackupNow.mockResolvedValue(backupRun());
        api.getBackupRun.mockResolvedValue(null);
        const { result } = await renderPanel();

        await act(async () => {
            await result.current.handleRunBackup();
        });

        expect(screen.getByRole("alertdialog")).toHaveTextContent("Backup interrotto");
        expect(result.current.isRunningBackup).toBe(false);
    });

    describe("prova di un backup", () => {
        const testRun = (overrides: object = {}) => ({
            id: 1,
            fileName: "db-backup-1.tar.gz",
            status: "running",
            phase: "open",
            error: null,
            customers: null,
            interventions: null,
            ...overrides,
        });

        const runTest = async () => {
            const { result } = await renderPanel();
            await act(async () => {
                await result.current.handleTestRestore("db-backup-1.tar.gz");
            });
            return result;
        };

        it("segue la prova e dice che cosa contiene il backup", async () => {
            api.startRestoreTest.mockResolvedValue(testRun());
            api.getRestoreTestRun.mockResolvedValue(testRun({ status: "success", customers: 1, interventions: 3400 }));
            const restoreTest = { at: "2026-12-27T10:00:00.000Z", status: "success" };
            api.getBackupSettings.mockResolvedValueOnce(settings).mockResolvedValue({ ...settings, restoreTest });

            const result = await runTest();

            expect(api.startRestoreTest).toHaveBeenCalledWith("db-backup-1.tar.gz");
            expect(screen.getByRole("alertdialog")).toHaveTextContent("Il backup funziona");
            expect(screen.getByRole("alertdialog")).toHaveTextContent(/1 cliente e 3\.?400 interventi/);
            expect(result.current.restoreTest).toEqual(restoreTest);
            expect(result.current.isTestingRestore).toBe(false);
        });

        it.each([
            ["la causa di un errore", testRun({ status: "failed", error: "dump rotto" }), "dump rotto"],
            ["un riavvio del server", null, "Prova interrotta"],
        ])("mostra %s", async (_caso, latest, text) => {
            api.startRestoreTest.mockResolvedValue(testRun());
            api.getRestoreTestRun.mockResolvedValue(latest);

            await runTest();

            expect(screen.getByRole("alertdialog")).toHaveTextContent(text);
        });

        it("dice perché non è potuta partire", async () => {
            api.startRestoreTest.mockRejectedValue(new Error("rete"));
            await runTest();
            expect(screen.getByRole("alertdialog")).toHaveTextContent("Impossibile avviare la prova");
        });
    });

    it("tiene il file scelto per il ripristino, e ignora una scelta annullata", async () => {
        const { result } = await renderPanel();
        const file = new File(["dump"], "backup.tar.gz");

        act(() => {
            result.current.handleRestoreFileSelected({
                target: { files: [file] },
            } as unknown as React.ChangeEvent<HTMLInputElement>);
        });
        expect(result.current.restoreUploadFile).toBe(file);

        act(() => {
            result.current.handleRestoreFileSelected({
                target: { files: [] },
            } as unknown as React.ChangeEvent<HTMLInputElement>);
        });
        expect(result.current.restoreUploadFile).toBe(file);
    });

    it("senza un ripristino in attesa la conferma non chiama il server", async () => {
        const { result } = await renderPanel();

        await act(async () => {
            await result.current.handleConfirmRestore();
        });

        expect(api.restoreBackupFromExisting).not.toHaveBeenCalled();
        expect(api.restoreBackupFromUpload).not.toHaveBeenCalled();
    });

    it("chiudendo il dialogo della chiave dimentica la password scritta", async () => {
        const { result } = await renderPanel();

        act(() => {
            result.current.openBackupKeyDialog();
            result.current.setBackupKeyPassword("segreta");
        });
        act(() => {
            result.current.closeBackupKeyDialog();
        });

        expect(result.current.isBackupKeyDialogOpen).toBe(false);
        expect(result.current.backupKeyPassword).toBe("");

        act(() => {
            result.current.openBackupKeyDialog();
        });
        expect(result.current.backupKeyPassword).toBe("");
    });

    it("con la chiave già mostrata non riapre il dialogo della password", async () => {
        api.getBackupKey.mockResolvedValue({ key: "ab".repeat(32) });
        const { result } = await renderPanel();

        act(() => {
            result.current.openBackupKeyDialog();
            result.current.setBackupKeyPassword("segreta");
        });
        await act(async () => {
            await result.current.handleRevealBackupKey();
        });
        act(() => {
            result.current.openBackupKeyDialog();
        });

        expect(result.current.isBackupKeyDialogOpen).toBe(false);
    });

    it("mentre recupera la chiave non si lascia chiudere il dialogo", async () => {
        let finishKey!: (value: unknown) => void;
        api.getBackupKey.mockReturnValue(new Promise((resolve) => (finishKey = resolve)));
        const { result } = await renderPanel();

        act(() => {
            result.current.openBackupKeyDialog();
            result.current.setBackupKeyPassword("segreta");
        });
        let revealing!: Promise<void>;
        act(() => {
            revealing = result.current.handleRevealBackupKey();
        });
        act(() => {
            result.current.closeBackupKeyDialog();
        });

        expect(result.current.isBackupKeyDialogOpen).toBe(true);

        await act(async () => {
            finishKey({ key: "cd".repeat(32) });
            await revealing;
        });
        expect(result.current.backupKey).toBe("cd".repeat(32));
    });
});
