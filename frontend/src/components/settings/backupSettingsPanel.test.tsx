import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

const api = vi.hoisted(() => ({
    getBackupSettings: vi.fn(),
    listBackupDumps: vi.fn(),
    restoreBackupFromExisting: vi.fn(),
    restoreBackupFromUpload: vi.fn(),
    updateBackupSettings: vi.fn(),
    runBackupNow: vi.fn(),
    testSmbConnection: vi.fn(),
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

/**
 * Il ripristino si sblocca solo dopo aver scritto RESTORE lettera per lettera: da solo il test
 * sta sotto i 5 secondi di default, ma con la suite intera o la coverage accesa li ha superati.
 * Come negli altri file con moduli lunghi, meglio un test lento di uno che scade e continua a
 * battere tasti nel DOM del test successivo.
 */
vi.setConfig({ testTimeout: 20000 });

import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import BackupSettingsPanel from "./backupSettingsPanel";
import { renderWithProviders } from "@/test/render";

const logout = vi.fn();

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
    restoreSecretsToReconfigure: ["Password SMTP"],
    runHistory: [],
};

/** Il Ripristino è chiuso di serie: i test che lo usano lo aprono prima. */
const openRestore = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Apri" }));
    await within(await screen.findByRole("table")).findByRole("button", { name: "Ripristina db-backup-1.tar.gz" });
};

const renderPanel = async () => {
    renderWithProviders(
        <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, logout }}>
            <BackupSettingsPanel />
        </AuthProviderContext.Provider>
    );
    await openRestore();
};

// Il pulsante c'è due volte, in tabella e nella scheda per il telefono (nascosta via CSS, che
// jsdom non applica): i test usano quello della tabella.
const restoreDumpButton = () =>
    within(screen.getByRole("table")).getByRole("button", { name: "Ripristina db-backup-1.tar.gz" });

beforeEach(() => {
    vi.clearAllMocks();
    api.getBackupSettings.mockResolvedValue(settings);
    api.listBackupDumps.mockResolvedValue([
        { fileName: "db-backup-1.tar.gz", sizeBytes: 2048, createdAt: "2026-09-10T21:00:00.000Z" },
    ]);
    api.restoreBackupFromExisting.mockResolvedValue({ ...settings, restoreSecretsToReconfigure: [], message: "Ok" });
    api.restoreBackupFromUpload.mockResolvedValue({ ...settings, restoreSecretsToReconfigure: [], message: "Ok" });
    logout.mockResolvedValue(undefined);
});

describe("BackupSettingsPanel", () => {
    /** La pagina Impostazioni lo usa per chiedere prima di lasciare la sezione. */
    it("segnala alla pagina le modifiche non salvate della configurazione", async () => {
        const onDirtyChange = vi.fn();
        renderWithProviders(
            <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, logout }}>
                <BackupSettingsPanel onDirtyChange={onDirtyChange} />
            </AuthProviderContext.Provider>
        );
        await openRestore();
        expect(onDirtyChange).toHaveBeenLastCalledWith(false);

        await userEvent.click(screen.getByLabelText("Backup automatico"));

        expect(onDirtyChange).toHaveBeenLastCalledWith(true);
    });

    it("se il caricamento fallisce la configurazione mostra «Riprova» al posto dei campi", async () => {
        api.getBackupSettings.mockRejectedValueOnce(new Error("Server irraggiungibile"));
        renderWithProviders(
            <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, logout }}>
                <BackupSettingsPanel />
            </AuthProviderContext.Provider>
        );

        expect(await screen.findByText(/Impossibile caricare le impostazioni backup/)).toBeInTheDocument();
        expect(screen.queryByLabelText("Backup automatico")).not.toBeInTheDocument();

        // Ora anche la card Stato mostra il suo «Riprova»: ognuno rilegge le stesse impostazioni.
        await userEvent.click(screen.getAllByRole("button", { name: "Riprova" })[0]);

        expect(await screen.findByLabelText("Backup automatico")).toBeInTheDocument();
        expect(api.updateBackupSettings).not.toHaveBeenCalled();
    });

    it("tiene chiuso il Ripristino finché non lo si apre", async () => {
        renderWithProviders(
            <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, logout }}>
                <BackupSettingsPanel />
            </AuthProviderContext.Provider>
        );

        const toggle = await screen.findByRole("button", { name: "Apri" });
        expect(toggle).toHaveAttribute("aria-expanded", "false");
        expect(screen.queryByRole("button", { name: "Ripristina da questo file" })).not.toBeInTheDocument();

        await userEvent.click(toggle);

        expect(screen.getByRole("button", { name: "Chiudi" })).toHaveAttribute("aria-expanded", "true");
        expect(screen.getByRole("button", { name: "Ripristina da questo file" })).toBeInTheDocument();
    });

    it("colora nella striscia dei 30 giorni il giorno di un backup fallito", async () => {
        const today = new Date();
        api.getBackupSettings.mockResolvedValue({
            ...settings,
            lastRunAt: today.toISOString(),
            lastRunStatus: "failed",
            lastError: "pg_dump non trovato",
            runHistory: [{ at: today.toISOString(), status: "failed", origin: "auto", nas: null }],
        });
        renderWithProviders(
            <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, logout }}>
                <BackupSettingsPanel />
            </AuthProviderContext.Provider>
        );

        expect(await screen.findByText("L'ultimo backup non è riuscito")).toBeInTheDocument();
        const cells = screen.getAllByRole("img", { name: /: (fallito|nessun backup)$/ });
        expect(cells).toHaveLength(30);
        expect(cells[29]).toHaveAccessibleName(/fallito$/);
        expect(cells[28]).toHaveAccessibleName(/nessun backup$/);
    });

    it("elenca i dump con la loro dimensione", async () => {
        await renderPanel();

        const row = within(screen.getByRole("table")).getByText("db-backup-1.tar.gz").closest("tr") as HTMLElement;
        expect(within(row).getByText("2 KB")).toBeInTheDocument();
    });

    it("mostra l'esito dell'ultima prova e il pulsante per farne un'altra", async () => {
        api.getBackupSettings.mockResolvedValue({
            ...settings,
            restoreTest: {
                at: "2026-12-01T03:00:00.000Z",
                fileName: "db-backup-1.tar.gz",
                origin: "auto",
                status: "failed",
                error: "dump rotto",
                customers: null,
                interventions: null,
            },
            nextRestoreTestAt: "2027-01-01T03:00:00.000Z",
        });
        await renderPanel();

        expect(await screen.findByText(/Ultima prova non riuscita/)).toBeInTheDocument();
        expect(screen.getByText(/dump rotto/)).toBeInTheDocument();
        expect(
            within(screen.getByRole("table")).getByRole("button", { name: "Prova db-backup-1.tar.gz" })
        ).toBeEnabled();
        expect(screen.getByText(/configura l'invio nella sezione Email/)).toBeInTheDocument();
    });

    it("mostra quali password vanno reinserite dopo un ripristino", async () => {
        await renderPanel();

        expect(screen.getByText("Password da reinserire dopo il ripristino")).toBeInTheDocument();
        expect(screen.getByRole("listitem")).toHaveTextContent("Password SMTP");
    });

    /**
     * Sovrascrivere il database è irreversibile: il pulsante si sblocca solo con la parola esatta e
     * con la password, che il server chiede di nuovo.
     */
    it("ripristina un dump solo dopo aver scritto RESTORE e la password", async () => {
        await renderPanel();

        await userEvent.click(restoreDumpButton());
        const dialog = screen.getByRole("dialog", { name: "Conferma ripristino database" });
        expect(dialog).toHaveAccessibleDescription(expect.stringContaining('"db-backup-1.tar.gz"'));

        const confirm = within(dialog).getByRole("button", { name: "Ripristina" });
        await userEvent.type(within(dialog).getByLabelText(/per confermare/), "restore");
        expect(confirm).toBeDisabled();

        await userEvent.clear(within(dialog).getByLabelText(/per confermare/));
        await userEvent.type(within(dialog).getByLabelText(/per confermare/), "RESTORE");
        // Parola giusta ma senza password: ancora bloccato.
        expect(confirm).toBeDisabled();

        await userEvent.type(within(dialog).getByLabelText(/^La tua password/), "segreta");
        await userEvent.click(within(dialog).getByLabelText(/Svuota lo schema/));
        await userEvent.click(confirm);

        await waitFor(() => {
            expect(api.restoreBackupFromExisting).toHaveBeenCalledWith(
                "db-backup-1.tar.gz",
                true,
                "segreta",
                undefined,
                false
            );
        });
        // Prima un attimo con l'esito a schermo, poi alla pagina di accesso.
        expect(await screen.findByText("Ripristino completato")).toBeInTheDocument();
        await waitFor(() => expect(navigate).toHaveBeenCalledWith("/login", { replace: true }), { timeout: 3000 });
    });

    it("ripristina da un file caricato", async () => {
        await renderPanel();
        const restoreFromFile = screen.getByRole("button", { name: "Ripristina da questo file" });
        expect(restoreFromFile).toBeDisabled();

        const file = new File(["dump"], "archivio.tar.gz", { type: "application/gzip" });
        await userEvent.upload(screen.getByLabelText("File .tar.gz o .sql"), file);

        expect(screen.getByText(/archivio\.tar\.gz/)).toBeInTheDocument();
        await userEvent.click(restoreFromFile);

        const dialog = screen.getByRole("dialog", { name: "Conferma ripristino database" });
        expect(dialog).toHaveAccessibleDescription(expect.stringContaining('"archivio.tar.gz"'));
        await userEvent.type(within(dialog).getByLabelText(/per confermare/), "RESTORE");
        await userEvent.type(within(dialog).getByLabelText(/^La tua password/), "segreta");
        await userEvent.click(within(dialog).getByRole("button", { name: "Ripristina" }));

        await waitFor(() => {
            expect(api.restoreBackupFromUpload).toHaveBeenCalledWith(file, false, "segreta", undefined, false);
        });
    });

    it("un backup non cifrato chiede una conferma in più, poi riparte con quella", async () => {
        api.restoreBackupFromExisting.mockRejectedValueOnce(
            Object.assign(new Error("400"), {
                isAxiosError: true,
                response: { status: 400, data: { message: "Non cifrato", field: "allowUnencrypted" } },
            })
        );
        await renderPanel();

        await userEvent.click(restoreDumpButton());
        const dialog = screen.getByRole("dialog", { name: "Conferma ripristino database" });
        await userEvent.type(within(dialog).getByLabelText(/per confermare/), "RESTORE");
        await userEvent.type(within(dialog).getByLabelText(/^La tua password/), "segreta");
        const confirm = within(dialog).getByRole("button", { name: "Ripristina" });
        await userEvent.click(confirm);

        expect(await within(dialog).findByText("Questo backup non è cifrato")).toBeInTheDocument();
        expect(screen.queryByText("Ripristino non riuscito")).not.toBeInTheDocument();
        expect(confirm).toBeDisabled();

        await userEvent.click(within(dialog).getByLabelText(/mi fido/));
        await userEvent.click(confirm);

        await waitFor(() =>
            expect(api.restoreBackupFromExisting).toHaveBeenLastCalledWith(
                "db-backup-1.tar.gz",
                false,
                "segreta",
                undefined,
                true
            )
        );
    });

    it("annullando la conferma non ripristina nulla", async () => {
        await renderPanel();

        await userEvent.click(restoreDumpButton());
        await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Annulla" }));

        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
        expect(api.restoreBackupFromExisting).not.toHaveBeenCalled();
    });
});

/**
 * La logica di salvataggio e di prova sta in `useBackupPanel` e ha i suoi test; qui si
 * verifica il collegamento dei campi, cioè che ognuno scriva l'impostazione giusta. Un
 * `onChange` copiato dal campo accanto e non corretto passerebbe tutti gli altri test.
 */
describe("BackupSettingsPanel: campi della pianificazione e del NAS", () => {
    const change = (label: string | RegExp, value: string) =>
        fireEvent.change(screen.getByLabelText(label), { target: { value } });

    const fillNasFields = async () => {
        await userEvent.click(screen.getByLabelText("Copia ogni backup su un NAS (SMB/CIFS)"));
        // Con la copia attiva host, condivisione, utente e password hanno l'asterisco
        // (`RequiredMark`), che è parte del testo dell'etichetta: da qui le espressioni regolari.
        change(/^Host \/ IP del NAS/, " nas.locale ");
        change(/^Nome condivisione/, "backup");
        change("Sottocartella (opzionale)", "laboratorio");
        change("Porta", "1445");
        change("Dominio/Workgroup (opzionale)", "UFFICIO");
        change(/^Utente/, "utente-nas");
        change(/^Password/, "segreta");
    };

    it("i campi del NAS compaiono solo quando la copia viene attivata, senza cambiare l'altezza", async () => {
        await renderPanel();

        // Ci sono già, grigi e disattivati: il riquadro ha la stessa altezza acceso o spento.
        expect(screen.getByLabelText(/Host \/ IP del NAS/)).toBeDisabled();
        expect(screen.getByRole("button", { name: "Testa connessione" })).toBeDisabled();

        await userEvent.click(screen.getByLabelText("Copia ogni backup su un NAS (SMB/CIFS)"));

        expect(screen.getByLabelText("Host / IP del NAS*(obbligatorio)")).toBeEnabled();
        expect(screen.getByRole("button", { name: "Testa connessione" })).toBeEnabled();
    });

    it("ogni campo arriva al salvataggio con il proprio valore", async () => {
        api.updateBackupSettings.mockResolvedValue({ ...settings, restoreSecretsToReconfigure: [] });
        await renderPanel();

        // Frequenza e orario si vedono solo con il dump automatico acceso: si scrivono prima di spegnerlo.
        change("Ogni quanti giorni", "3");
        change("Orario", "03:30");
        // Il campo orario conferma quello che è scritto quando lo si lascia.
        fireEvent.blur(screen.getByLabelText("Orario"));
        await userEvent.click(screen.getByLabelText("Backup automatico"));
        expect(screen.getByLabelText("Ogni quanti giorni")).toBeDisabled();
        change("Giorni di backup da mantenere", "7");
        await fillNasFields();
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateBackupSettings).toHaveBeenCalledWith(
                expect.objectContaining({
                    autoEnabled: false,
                    frequencyDays: 3,
                    runAt: "03:30",
                    maxBackupsToKeep: 7,
                    smbEnabled: true,
                    smbHost: "nas.locale",
                    smbShare: "backup",
                    smbPath: "laboratorio",
                    smbPort: 1445,
                    smbDomain: "UFFICIO",
                    smbUsername: "utente-nas",
                    smbPassword: "segreta",
                })
            );
        });
    });

    it("a ore si scelgono giorni, intervallo e fascia, e si vedono gli orari che ne escono", async () => {
        api.updateBackupSettings.mockResolvedValue({ ...settings, restoreSecretsToReconfigure: [] });
        await renderPanel();

        await userEvent.click(screen.getByRole("radio", { name: "A ore" }));
        expect(screen.queryByLabelText("Ogni quanti giorni")).not.toBeInTheDocument();

        // Lunedì-sabato di partenza: si toglie il sabato e si aggiunge la domenica.
        await userEvent.click(screen.getByRole("button", { name: "Sabato" }));
        await userEvent.click(screen.getByRole("button", { name: "Domenica" }));
        expect(screen.getByRole("button", { name: "Sabato" })).toHaveAttribute("aria-pressed", "false");

        change("Ogni quante ore", "3");
        expect(screen.getByText("5 backup al giorno, alle 08:00, 11:00, 14:00, 17:00, 20:00.")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateBackupSettings).toHaveBeenCalledWith(
                expect.objectContaining({
                    scheduleMode: "hours",
                    weekdays: [0, 1, 2, 3, 4, 5],
                    intervalHours: 3,
                    windowStart: "08:00",
                    windowEnd: "20:00",
                })
            );
        });
    });

    it("la prova di connessione usa i valori scritti nei campi", async () => {
        api.testSmbConnection.mockResolvedValue({ message: "Connessione al NAS riuscita" });
        await renderPanel();

        await fillNasFields();
        await userEvent.click(screen.getByRole("button", { name: "Testa connessione" }));

        await waitFor(() => {
            expect(api.testSmbConnection).toHaveBeenCalledWith({
                host: "nas.locale",
                share: "backup",
                path: "laboratorio",
                domain: "UFFICIO",
                port: 1445,
                username: "utente-nas",
                password: "segreta",
            });
        });
    });

    /** Gli errori stanno sotto il loro campo, letti insieme a lui; il primo sbagliato ha il focus. */
    it("mostra gli errori del NAS sotto i campi e li toglie correggendoli", async () => {
        await renderPanel();

        await userEvent.click(screen.getByLabelText("Copia ogni backup su un NAS (SMB/CIFS)"));
        change(/^Nome condivisione/, "backup");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        const host = screen.getByLabelText(/^Host \/ IP del NAS/);
        expect(host).toHaveAccessibleDescription("Specifica l'host del NAS");
        expect(host).toHaveAttribute("aria-invalid", "true");
        expect(host).toHaveFocus();
        expect(screen.getByLabelText(/^Utente/)).toHaveAccessibleDescription("Specifica l'utente del NAS");
        expect(screen.getByLabelText(/^Password/)).toHaveAccessibleDescription(
            "Specifica una password per la connessione al NAS"
        );
        expect(screen.getByLabelText(/^Nome condivisione/)).not.toHaveAccessibleDescription();
        expect(api.updateBackupSettings).not.toHaveBeenCalled();

        change(/^Host \/ IP del NAS/, "nas.locale");
        expect(host).not.toHaveAccessibleDescription();
        expect(host).not.toHaveAttribute("aria-invalid");
    });

    /** Senza email configurata l'avviso non partirebbe: la casella resta spenta e lo spiega. */
    it("l'avviso email si può attivare solo con l'invio email configurato", async () => {
        await renderPanel();
        expect(screen.getByLabelText("Email se il backup automatico non riesce")).toBeDisabled();

        cleanup();
        api.getBackupSettings.mockResolvedValue({ ...settings, emailConfigured: true });
        api.updateBackupSettings.mockResolvedValue({ ...settings, emailConfigured: true });
        await renderPanel();

        await userEvent.click(screen.getByLabelText("Email se il backup automatico non riesce"));
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateBackupSettings).toHaveBeenCalledWith(
                expect.objectContaining({ notifyEmailOnFailure: true })
            );
        });
    });

    /** Salvato acceso quando l'email c'era, poi l'email è stata tolta: va almeno spento. */
    it("l'avviso rimasto acceso senza email si può spegnere, e poi si blocca", async () => {
        api.getBackupSettings.mockResolvedValue({ ...settings, notifyEmailOnFailure: true });
        api.updateBackupSettings.mockResolvedValue({ ...settings, restoreSecretsToReconfigure: [] });
        await renderPanel();

        const checkbox = screen.getByLabelText("Email se il backup automatico non riesce");
        expect(checkbox).toBeEnabled();

        await userEvent.click(checkbox);
        expect(checkbox).not.toBeChecked();
        expect(checkbox).toBeDisabled();

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));
        await waitFor(() => {
            expect(api.updateBackupSettings).toHaveBeenCalledWith(
                expect.objectContaining({ notifyEmailOnFailure: false })
            );
        });
    });
});
