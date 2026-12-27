import { startTransition, useEffect, useState } from "react";
import type { ChangeEvent } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { useAuth } from "@/components/use-auth";
import { useBusyGuard } from "@/components/use-busy-guard";
import {
    getApiErrorField,
    getApiErrorMessage,
    getBackupDumpDownloadUrl,
    getBackupKey,
    getBackupRun,
    getBackupSettings,
    getRestoreTestRun,
    listBackupDumps,
    restoreBackupFromExisting,
    restoreBackupFromUpload,
    runBackupNow,
    startRestoreTest,
    testSmbConnection,
    updateBackupSettings,
    type BackupDumpFileDto,
    type BackupRunDto,
    type BackupSettingsDto,
    type BackupSettingsInput,
} from "@/lib/api";
import { isSettingsFormDirty } from "@/lib/settingsForm";
import { formatFileSize } from "@/lib/utils";
import { useSettingsForm } from "@/hooks/useSettingsForm";

export const restoreConfirmKeyword = "RESTORE";

const BACKUP_POLL_INTERVAL_MS = 1000;
const RESTORE_SUCCESS_PAUSE_MS = 1500;
const BACKUP_MAX_POLLS = 60 * 30; // mezz'ora: un dump grande su un NAS lento può metterci
const BACKUP_BUSY_NOTE =
    "Il tempo dipende dalla dimensione dei dati. Il backup continua sul server anche se chiudi la pagina, ma qui non ne vedresti l'esito.";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Le fasi del dump come le scrive il server (BackupPhase); la copia sul NAS solo se è attiva. */
const backupSteps = (smbEnabled: boolean) => [
    { key: "export", label: "Esportazione del database" },
    { key: "archive", label: "Compressione e cifratura" },
    ...(smbEnabled ? [{ key: "smb", label: "Copia sul NAS" }] : []),
    { key: "cleanup", label: "Pulizia dei dump vecchi" },
];

/** Le fasi della prova come le scrive il server (RestoreTestPhase). */
const restoreTestSteps = [
    { key: "open", label: "Apertura del backup" },
    { key: "load", label: "Caricamento in un database di prova" },
    { key: "check", label: "Controllo dei dati" },
];

const RESTORE_TEST_BUSY = {
    kind: "backup" as const,
    title: "Prova del backup in corso...",
    description: "I dati in uso non vengono toccati. La prova continua sul server anche se chiudi la pagina.",
    steps: restoreTestSteps,
};

/** "120 clienti e 3.400 interventi": quello che una prova ha trovato nel backup. */
export const restoreTestSummary = ({
    customers,
    interventions,
}: {
    customers: number | null;
    interventions: number | null;
}) => {
    const count = (value: number | null, one: string, many: string) =>
        `${(value ?? 0).toLocaleString("it-IT")} ${value === 1 ? one : many}`;

    return `${count(customers, "cliente", "clienti")} e ${count(interventions, "intervento", "interventi")}`;
};

/** "232 MB · copiato sul NAS", la riga sotto "Backup completato". */
const backupSummary = (run: BackupRunDto) =>
    [
        run.dumpSizeBytes !== null ? formatFileSize(run.dumpSizeBytes) : null,
        run.smbStatus === "success" ? "copiato sul NAS" : "salvato sul server",
    ]
        .filter(Boolean)
        .join(" · ");

export type PendingRestore = { type: "existing"; fileName: string } | { type: "upload"; file: File };

/**
 * I campi del form che hanno una validazione. Il nome è anche l'`id` del controllo nella
 * pagina, così l'errore sa sotto quale campo andare (vedi `FieldError`) e quale mettere a fuoco.
 * L'ordine è quello della pagina: il focus va al primo sbagliato.
 */
const validatedFields = [
    "frequencyDays",
    "runAt",
    "weekdays",
    "intervalHours",
    "windowStart",
    "windowEnd",
    "maxBackupsToKeep",
    "notifyEmailOnFailure",
    "smbHost",
    "smbShare",
    "smbPort",
    "smbUsername",
    "smbPassword",
] as const;

export type BackupField = (typeof validatedFields)[number];
export type BackupFieldErrors = Partial<Record<BackupField, string>>;

const smbFields: BackupField[] = ["smbHost", "smbShare", "smbPort", "smbUsername", "smbPassword"];

const defaultForm: BackupSettingsInput = {
    autoEnabled: false,
    scheduleMode: "days",
    frequencyDays: 1,
    runAt: "02:00",
    weekdays: [1, 2, 3, 4, 5, 6],
    intervalHours: 2,
    windowStart: "08:00",
    windowEnd: "20:00",
    maxBackupsToKeep: 14,
    notifyEmailOnFailure: false,
    smbEnabled: false,
    smbHost: "",
    smbShare: "",
    smbPath: "",
    smbDomain: "",
    smbPort: 445,
    smbUsername: "",
    smbPassword: "",
};

// La cartella è solo da mostrare: è quella montata dal compose, il server non la fa scegliere.
const defaultOutputDir = "backups";

/**
 * I campi modificabili del form, letti dal DTO intero che arriva dal server: come
 * `updateSettingsPanel.tsx` fa con `status`, ma lì il pannello è di sola lettura e qui c'è
 * anche un form da modificare, quindi serve la proiezione sui soli campi che il form scrive
 * (più `smbPassword`, che il server non restituisce mai).
 *
 * Prima questa stessa conversione era scritta due volte, identica, nel caricamento e nel
 * salvataggio (ora li fa `useSettingsForm`); e le 16 informazioni di sola lettura
 * (`lastRunAt`, `smbLastStatus`, ...) erano altrettanti `useState` riassegnati con un sottoinsieme diverso di setter in ognuno
 * dei quattro punti che ricevono il DTO intero dal server (caricamento, salvataggio,
 * esecuzione del dump, ripristino) — tanto che `lastRunOrigin` non veniva mai ripreso da
 * nessuno dei quattro.
 */
const toFormValues = (settings: BackupSettingsDto): BackupSettingsInput => ({
    autoEnabled: settings.autoEnabled,
    scheduleMode: settings.scheduleMode,
    frequencyDays: settings.frequencyDays,
    runAt: settings.runAt,
    weekdays: settings.weekdays,
    intervalHours: settings.intervalHours,
    windowStart: settings.windowStart,
    windowEnd: settings.windowEnd,
    maxBackupsToKeep: settings.maxBackupsToKeep,
    notifyEmailOnFailure: settings.notifyEmailOnFailure,
    smbEnabled: settings.smbEnabled,
    smbHost: settings.smbHost,
    smbShare: settings.smbShare,
    smbPath: settings.smbPath,
    smbDomain: settings.smbDomain,
    smbPort: settings.smbPort,
    smbUsername: settings.smbUsername,
    smbPassword: "",
});

/** Host, condivisione e utente del NAS, che salvataggio e prova di connessione chiedono entrambi. */
const smbRequiredErrors = (values: BackupSettingsInput, prefix: string): BackupFieldErrors => {
    const nextErrors: BackupFieldErrors = {};
    const message = (what: string) => (prefix ? `${prefix} specifica ${what}` : `Specifica ${what}`);

    if (!values.smbHost.trim()) {
        nextErrors.smbHost = message("l'host del NAS");
    }

    if (!values.smbShare.trim()) {
        nextErrors.smbShare = message("il nome della condivisione");
    }

    if (!values.smbUsername.trim()) {
        nextErrors.smbUsername = message("l'utente del NAS");
    }

    return nextErrors;
};

/**
 * Le regole del salvataggio. Gli errori vanno sotto i campi, non in un toast: il messaggio resta
 * finché non lo si corregge e dice *quale* campo è il problema, mentre un toast spariva dopo
 * pochi secondi senza dirlo. I toast restano per il server.
 */
const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

const validateBackupForm = (values: BackupSettingsInput, settings: BackupSettingsDto | null): BackupFieldErrors => {
    const nextErrors: BackupFieldErrors = {};

    // Si controlla solo la modalità scelta: i campi dell'altra restano salvati ma non contano.
    if (values.scheduleMode === "days") {
        if (!Number.isInteger(values.frequencyDays) || values.frequencyDays <= 0) {
            nextErrors.frequencyDays = "La frequenza deve essere un numero intero positivo";
        }

        if (!timePattern.test(values.runAt)) {
            nextErrors.runAt = "L'orario deve essere nel formato HH:mm";
        }
    } else {
        if (values.weekdays.length === 0) {
            nextErrors.weekdays = "Scegli almeno un giorno";
        }

        if (!Number.isInteger(values.intervalHours) || values.intervalHours < 1 || values.intervalHours > 12) {
            nextErrors.intervalHours = "Scegli un intervallo tra 1 e 12 ore";
        }

        if (!timePattern.test(values.windowStart)) {
            nextErrors.windowStart = "L'orario deve essere nel formato HH:mm";
        }

        if (!timePattern.test(values.windowEnd)) {
            nextErrors.windowEnd = "L'orario deve essere nel formato HH:mm";
        } else if (timePattern.test(values.windowStart) && values.windowEnd <= values.windowStart) {
            // "HH:mm" con lo zero davanti si confronta bene anche come testo.
            nextErrors.windowEnd = "Deve venire dopo l'orario di inizio";
        }
    }

    if (!Number.isInteger(values.maxBackupsToKeep) || values.maxBackupsToKeep <= 0) {
        nextErrors.maxBackupsToKeep = "Il numero di backup da mantenere deve essere un numero intero positivo";
    }

    if (values.notifyEmailOnFailure && !settings?.emailConfigured) {
        nextErrors.notifyEmailOnFailure = "Configura prima l'invio email nelle impostazioni per attivare questo avviso";
    }

    if (values.smbEnabled) {
        Object.assign(nextErrors, smbRequiredErrors(values, ""));

        if (!settings?.smbPasswordSet && !values.smbPassword?.trim()) {
            nextErrors.smbPassword = "Specifica una password per la connessione al NAS";
        }

        if (!Number.isInteger(values.smbPort) || values.smbPort <= 0 || values.smbPort > 65535) {
            nextErrors.smbPort = "La porta SMB deve essere un numero valido";
        }
    }

    return nextErrors;
};

type Options = {
    /** Chiamata a ogni cambio di "ci sono modifiche non salvate", e con `false` allo smontaggio. */
    onDirtyChange?: (isDirty: boolean) => void;
};

/**
 * Tutto lo stato e le azioni del pannello backup. Sta in un hook separato dalle schede
 * che lo mostrano perché il pannello ha una ventina di variabili di stato condivise fra
 * schede diverse: passarle come prop una per una renderebbe illeggibili le firme, e
 * duplicarle per scheda le disallineerebbe (lo stesso `lastRunStatus` è aggiornato sia
 * dal salvataggio sia dall'esecuzione del dump).
 */
export const useBackupPanel = ({ onDirtyChange }: Options = {}) => {
    const { setBusy } = useBusyGuard();
    const { logout } = useAuth();
    const navigate = useNavigate();
    // `settings` è l'ultimo DTO arrivato dal server: unica fonte sia dei campi di sola lettura
    // (stato dell'ultima esecuzione, del NAS, del ripristino...) sia dei valori salvati, con cui
    // si confronta il form per `isDirty`. `null` finché non è ancora arrivato nulla.
    const {
        data: settings,
        setData: setSettings,
        formValues,
        setFormValues,
        isDirty,
        discardChanges,
        isLoading,
        loadFailed,
        reload: reloadSettings,
        isSaving,
        errors,
        setErrors,
        reportErrors,
        handleSave,
    } = useSettingsForm({
        load: getBackupSettings,
        save: (values) =>
            updateBackupSettings({
                ...values,
                smbHost: values.smbHost.trim(),
                smbShare: values.smbShare.trim(),
                smbPath: values.smbPath.trim(),
                smbDomain: values.smbDomain.trim(),
                smbUsername: values.smbUsername.trim(),
            }),
        toForm: toFormValues,
        defaultValues: defaultForm,
        validate: validateBackupForm,
        fieldOrder: validatedFields,
        // La password del NAS non torna mai dal server: scriverne una nuova è di per sé una modifica.
        isDirty: (current, saved) => isSettingsFormDirty(current, saved, ["smbPassword"]),
        onDirtyChange,
        messages: {
            loadError: "Impossibile caricare le impostazioni backup",
            saveError: "Impossibile salvare le impostazioni backup",
            saved: "Impostazioni backup salvate",
        },
    });
    const [isRunningBackup, setIsRunningBackup] = useState(false);
    const [dumpFiles, setDumpFiles] = useState<BackupDumpFileDto[]>([]);
    const [isLoadingDumps, setIsLoadingDumps] = useState(false);
    const [isTestingRestore, setIsTestingRestore] = useState(false);
    const [isTestingSmb, setIsTestingSmb] = useState(false);

    const [restoreUploadFile, setRestoreUploadFile] = useState<File | null>(null);
    const [resetSchemaOnRestore, setResetSchemaOnRestore] = useState(false);
    const [isRestoring, setIsRestoring] = useState(false);
    const [pendingRestore, setPendingRestore] = useState<PendingRestore | null>(null);
    const [restoreConfirmText, setRestoreConfirmText] = useState("");
    const [restoreBackupKeyInput, setRestoreBackupKeyInput] = useState("");
    const [restorePassword, setRestorePassword] = useState("");
    // `null` finché il server non dice che il backup non è cifrato; poi se la conferma è spuntata.
    const [unencryptedTrust, setUnencryptedTrust] = useState<boolean | null>(null);
    const [backupKey, setBackupKey] = useState<string | null>(null);
    const [isLoadingBackupKey, setIsLoadingBackupKey] = useState(false);
    const [isBackupKeyDialogOpen, setIsBackupKeyDialogOpen] = useState(false);
    const [backupKeyPassword, setBackupKeyPassword] = useState("");

    const loadDumpFiles = async () => {
        setIsLoadingDumps(true);

        try {
            setDumpFiles(await listBackupDumps());
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile caricare l'elenco dei dump"));
        } finally {
            setIsLoadingDumps(false);
        }
    };

    // Caricamento iniziale dell'elenco dei dump: gira una volta sola al montaggio del pannello
    // (le impostazioni le carica `useSettingsForm`).
    useEffect(() => {
        startTransition(() => {
            void loadDumpFiles();
        });
    }, []);

    /**
     * Aggiorna il form e toglie l'errore dei campi toccati: chi lo sta correggendo non deve
     * rivederlo. Spegnere o riaccendere la copia sul NAS toglie tutti quelli del NAS, che da
     * spento non si validano.
     */
    const changeFormValues = (values: Partial<BackupSettingsInput>) => {
        setFormValues((prev) => ({ ...prev, ...values }));
        setErrors((prev) => {
            const touched = "smbEnabled" in values ? [...Object.keys(values), ...smbFields] : Object.keys(values);
            return Object.fromEntries(Object.entries(prev).filter(([field]) => !touched.includes(field)));
        });
    };

    const handleTestSmbConnection = async () => {
        if (isTestingSmb) {
            return;
        }

        const password = formValues.smbPassword?.trim();
        const nextErrors = smbRequiredErrors(formValues, "Per testare la connessione");

        // Anche con una password già salvata: quella resta sul server, la prova usa la scritta.
        if (!password) {
            nextErrors.smbPassword = "Per testare la connessione scrivi la password";
        }

        // `!password` è già fra gli errori: qui serve a TypeScript, che non lo sa.
        if (reportErrors(nextErrors) || !password) {
            return;
        }

        try {
            setIsTestingSmb(true);
            const result = await testSmbConnection({
                host: formValues.smbHost.trim(),
                share: formValues.smbShare.trim(),
                path: formValues.smbPath.trim(),
                domain: formValues.smbDomain.trim(),
                port: formValues.smbPort,
                username: formValues.smbUsername.trim(),
                password,
            });
            toast.success(result.message);
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Connessione al NAS non riuscita"));
        } finally {
            setIsTestingSmb(false);
        }
    };

    const handleDownloadDump = (fileName: string) => {
        window.location.assign(getBackupDumpDownloadUrl(fileName));
    };

    const handleRunBackup = async () => {
        if (isRunningBackup || isLoading) {
            return;
        }

        // Prima della risposta si usa il NAS del modulo; poi quello che il server dice di usare
        // davvero (il modulo può avere il NAS acceso ma non ancora salvato, o viceversa).
        let steps = backupSteps(formValues.smbEnabled);
        const showProgress = (activeStepKey: string | null) =>
            setBusy({
                kind: "backup",
                title: "Backup in corso...",
                description: BACKUP_BUSY_NOTE,
                steps,
                activeStepKey,
            });
        // L'errore resta nella finestra finché non si chiude, con il passo in cui si è fermato.
        const showError = (title: string, message: string) =>
            setBusy((prev) => ({
                ...(prev ?? { kind: "backup", title: "Backup in corso...", description: BACKUP_BUSY_NOTE }),
                outcome: { status: "error", title, message, dismissible: true },
            }));

        setIsRunningBackup(true);
        showProgress("export");

        try {
            const started = await runBackupNow();
            let run = started;
            steps = backupSteps(started.smbEnabled);
            if (run.status === "running") {
                showProgress(run.phase);
            }

            // Il dump gira sul server: si legge la fase finché non finisce. Un errore di rete
            // isolato non è la fine del backup, si riprova al giro dopo.
            for (let attempt = 0; run.status === "running"; attempt += 1) {
                if (attempt >= BACKUP_MAX_POLLS) {
                    showError(
                        "Il backup non ha risposto in tempo",
                        "È in corso da troppo tempo: controlla lo stato del server prima di riprovare."
                    );
                    return;
                }

                await sleep(BACKUP_POLL_INTERVAL_MS);

                try {
                    const latest = await getBackupRun();

                    if (!latest || latest.id !== started.id) {
                        showError(
                            "Backup interrotto",
                            "Il server si è riavviato durante il backup: il dump potrebbe non essere stato creato."
                        );
                        return;
                    }

                    run = latest;
                } catch {
                    continue;
                }

                if (run.status === "running") {
                    showProgress(run.phase);
                }
            }

            // Le impostazioni (ultimo backup, stato del NAS) e l'elenco dei dump sono cambiati.
            try {
                setSettings(await getBackupSettings());
            } catch {
                // Restano quelle di prima: l'esito qui sotto dice già com'è andata.
            }
            void loadDumpFiles();

            if (run.status === "failed") {
                showError("Backup non riuscito", run.error ?? "Il server non ha indicato la causa.");
                return;
            }

            setBusy((prev) => ({
                ...(prev ?? { kind: "backup", title: "Backup in corso...", description: BACKUP_BUSY_NOTE }),
                activeStepKey: null,
                outcome:
                    run.smbStatus === "failed"
                        ? {
                              status: "error",
                              title: "Copia sul NAS non riuscita",
                              message: `${run.message ?? ""}
Il dump è comunque salvato sul server.`.trim(),
                              dismissible: true,
                          }
                        : {
                              status: "success",
                              title: "Backup completato",
                              message: backupSummary(run),
                              dismissible: true,
                          },
            }));
        } catch (error) {
            showError("Impossibile avviare il backup", getApiErrorMessage(error, "Dump database non riuscito"));
        } finally {
            setIsRunningBackup(false);
        }
    };

    const handleTestRestore = async (fileName: string) => {
        if (isTestingRestore) {
            return;
        }

        const showProgress = (activeStepKey: string) =>
            setBusy({ ...RESTORE_TEST_BUSY, subtitle: fileName, activeStepKey });
        const showError = (title: string, message: string) =>
            setBusy((prev) => ({
                ...(prev ?? RESTORE_TEST_BUSY),
                outcome: { status: "error", title, message, dismissible: true },
            }));

        setIsTestingRestore(true);
        showProgress("open");

        try {
            const started = await startRestoreTest(fileName);
            let run = started;

            for (let attempt = 0; run.status === "running"; attempt += 1) {
                if (attempt >= BACKUP_MAX_POLLS) {
                    showError(
                        "La prova non ha risposto in tempo",
                        "È in corso da troppo tempo: l'esito comparirà in Stato backup quando finisce."
                    );
                    return;
                }

                await sleep(BACKUP_POLL_INTERVAL_MS);

                try {
                    const latest = await getRestoreTestRun();

                    if (!latest || latest.id !== started.id) {
                        showError("Prova interrotta", "Il server si è riavviato durante la prova: ripetila.");
                        return;
                    }

                    run = latest;
                } catch {
                    // Un errore di rete isolato non è la fine della prova: si riprova al giro dopo.
                    continue;
                }

                if (run.status === "running") {
                    showProgress(run.phase);
                }
            }

            try {
                setSettings(await getBackupSettings());
            } catch {
                // L'esito qui sotto dice già com'è andata.
            }

            if (run.status === "failed") {
                showError("Prova non riuscita", run.error ?? "Il server non ha indicato la causa.");
                return;
            }

            setBusy({
                ...RESTORE_TEST_BUSY,
                subtitle: fileName,
                activeStepKey: null,
                outcome: {
                    status: "success",
                    title: "Il backup funziona",
                    message: `Si ripristina senza errori: contiene ${restoreTestSummary(run)}.`,
                    dismissible: true,
                },
            });
        } catch (error) {
            showError("Impossibile avviare la prova", getApiErrorMessage(error, "Prova del backup non riuscita"));
        } finally {
            setIsTestingRestore(false);
        }
    };

    const handleRestoreFileSelected = (event: ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];

        if (!file) {
            return;
        }

        setRestoreUploadFile(file);
    };

    const openRestoreConfirm = (source: PendingRestore) => {
        setPendingRestore(source);
        setRestoreConfirmText("");
        setRestoreBackupKeyInput("");
        setRestorePassword("");
        setUnencryptedTrust(null);
    };

    const closeRestoreConfirm = () => {
        if (isRestoring) {
            return;
        }

        setPendingRestore(null);
        setRestoreConfirmText("");
        setRestoreBackupKeyInput("");
        setRestorePassword("");
        setUnencryptedTrust(null);
    };

    const openBackupKeyDialog = () => {
        if (backupKey) {
            return;
        }

        setBackupKeyPassword("");
        setIsBackupKeyDialogOpen(true);
    };

    const closeBackupKeyDialog = () => {
        if (isLoadingBackupKey) {
            return;
        }

        setIsBackupKeyDialogOpen(false);
        setBackupKeyPassword("");
    };

    const handleRevealBackupKey = async () => {
        if (isLoadingBackupKey || backupKey || !backupKeyPassword) {
            return;
        }

        try {
            setIsLoadingBackupKey(true);
            const result = await getBackupKey(backupKeyPassword);
            setBackupKey(result.key);
            setIsBackupKeyDialogOpen(false);
            setBackupKeyPassword("");
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile recuperare la chiave di backup"));
        } finally {
            setIsLoadingBackupKey(false);
        }
    };

    const handleConfirmRestore = async () => {
        if (!pendingRestore || isRestoring) {
            return;
        }

        try {
            setIsRestoring(true);
            setBusy({
                kind: "restore",
                title: "Ripristino database in corso...",
                subtitle: pendingRestore.type === "existing" ? pendingRestore.fileName : pendingRestore.file.name,
                description:
                    "Non chiudere o ricaricare la pagina: il tempo dipende dalla dimensione del dump, e al termine dovrai accedere di nuovo.",
            });

            const backupKeyOverride = restoreBackupKeyInput.trim() || undefined;
            const result =
                pendingRestore.type === "existing"
                    ? await restoreBackupFromExisting(
                          pendingRestore.fileName,
                          resetSchemaOnRestore,
                          restorePassword,
                          backupKeyOverride,
                          unencryptedTrust === true
                      )
                    : await restoreBackupFromUpload(
                          pendingRestore.file,
                          resetSchemaOnRestore,
                          restorePassword,
                          backupKeyOverride,
                          unencryptedTrust === true
                      );

            setSettings(result);

            if (result.restoreSecretsToReconfigure.length > 0) {
                toast.warning(result.message);
            } else {
                toast.success(result.message);
            }

            setPendingRestore(null);
            setRestoreConfirmText("");
            setRestorePassword("");
            setUnencryptedTrust(null);
            setRestoreUploadFile(null);
            setIsRestoring(false);
            // Un attimo con l'esito a schermo, poi alla pagina di accesso: senza, la pagina
            // cambiava di colpo e non si capiva se il ripristino fosse andato a buon fine.
            setBusy((prev) =>
                prev
                    ? {
                          ...prev,
                          outcome: {
                              status: "success",
                              title: "Ripristino completato",
                              message: "Ti porto alla pagina di accesso",
                          },
                      }
                    : prev
            );
            await sleep(RESTORE_SUCCESS_PAUSE_MS);
            setBusy(null);

            // I dati utente/sessione ripristinati non coincidono più con quelli con cui si è
            // effettuato l'accesso: forziamo un nuovo login per ripartire da uno stato coerente.
            // Navighiamo prima (senza "from" in state) così dopo il login si atterra sulla
            // dashboard e non sulla stessa pagina impostazioni da cui è partito il ripristino.
            navigate("/login", { replace: true });

            try {
                await logout();
            } catch {
                // La sessione corrente potrebbe già non esistere più nel database ripristinato.
            }
        } catch (error) {
            // L'errore resta nella finestra finché non si chiude; il dialogo di conferma resta
            // aperto sotto, per correggere (es. la chiave) e riprovare.
            setIsRestoring(false);

            if (getApiErrorField(error) === "allowUnencrypted") {
                // Non è un errore: il dialogo sotto chiede la conferma in più.
                setBusy(null);
                setUnencryptedTrust(false);
                return;
            }

            setBusy((prev) => ({
                ...(prev ?? { kind: "restore", title: "Ripristino database in corso...", description: "" }),
                outcome: {
                    status: "error",
                    title: "Ripristino non riuscito",
                    message: getApiErrorMessage(error, "Il server non ha indicato la causa."),
                    dismissible: true,
                },
            }));
        }
    };

    const totalDumpsSize = dumpFiles.reduce((total, dump) => total + dump.sizeBytes, 0);

    return {
        isLoading,
        loadFailed,
        reloadSettings,
        isSaving,
        isRunningBackup,
        formValues,
        setFormValues,
        changeFormValues,
        errors,
        isDirty,
        discardChanges,
        outputDir: settings?.outputDir ?? defaultOutputDir,
        lastRunAt: settings?.lastRunAt ?? null,
        lastRunStatus: settings?.lastRunStatus ?? "idle",
        lastError: settings?.lastError ?? null,
        nextRunAt: settings?.nextRunAt ?? null,
        lastDumpPath: settings?.lastDumpPath ?? null,
        emailConfigured: settings?.emailConfigured ?? false,
        dumpFiles,
        isLoadingDumps,
        totalDumpsSize,
        smbPasswordSet: settings?.smbPasswordSet ?? false,
        smbLastRunAt: settings?.smbLastRunAt ?? null,
        smbLastStatus: settings?.smbLastStatus ?? "idle",
        smbLastError: settings?.smbLastError ?? null,
        isTestingSmb,
        restoreUploadFile,
        resetSchemaOnRestore,
        setResetSchemaOnRestore,
        isRestoring,
        pendingRestore,
        restoreConfirmText,
        setRestoreConfirmText,
        lastRestoreAt: settings?.lastRestoreAt ?? null,
        lastRestoreStatus: settings?.lastRestoreStatus ?? "idle",
        lastRestoreError: settings?.lastRestoreError ?? null,
        lastRestoreFileName: settings?.lastRestoreFileName ?? null,
        // `?? null` anche per un backend ancora senza la prova (aggiornamento a metà).
        restoreTest: settings?.restoreTest ?? null,
        nextRestoreTestAt: settings?.nextRestoreTestAt ?? null,
        isTestingRestore,
        secretsToReconfigure: settings?.restoreSecretsToReconfigure ?? [],
        // `?? []` anche per un backend ancora senza storico (aggiornamento a metà).
        runHistory: settings?.runHistory ?? [],
        restoreBackupKeyInput,
        setRestoreBackupKeyInput,
        restorePassword,
        setRestorePassword,
        unencryptedTrust,
        setUnencryptedTrust,
        backupKey,
        isLoadingBackupKey,
        isBackupKeyDialogOpen,
        backupKeyPassword,
        setBackupKeyPassword,
        loadDumpFiles,
        handleSave,
        handleTestSmbConnection,
        handleDownloadDump,
        handleRunBackup,
        handleTestRestore,
        handleRestoreFileSelected,
        openRestoreConfirm,
        closeRestoreConfirm,
        handleConfirmRestore,
        openBackupKeyDialog,
        closeBackupKeyDialog,
        handleRevealBackupKey,
    };
};

export type BackupPanel = ReturnType<typeof useBackupPanel>;
