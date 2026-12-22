/**
 * Punto di ingresso del backup: lettura/scrittura delle impostazioni, esecuzione del
 * dump e scheduler automatico. I dettagli stanno nei moduli affiancati —
 * `backupFiles` (nomi e percorsi), `backupState` (impostazioni persistite),
 * `backupProcess` (pg_dump/psql/tar), `backupSmb` (copia su NAS),
 * `backupRestore` (ripristino), `backupLock` (mutua esclusione fra dump e ripristino).
 *
 * Questo file resta anche la facciata verso il resto dell'app: le rotte importano da
 * qui, non dai singoli moduli.
 */
import { BackupManagerError } from "./backupError";
import { buildArchiveFilePath, getConfiguredOutputDir, pruneOldBackups } from "./backupFiles";
import { assertNoOperationInProgress, beginDump, endDump, isDumpInProgress } from "./backupLock";
import { createBackupArchive } from "./backupProcess";
import { pruneOldSmbBackups, uploadDumpToSmb, type SmbConnectionConfig } from "./backupSmb";
import {
    recordRun,
    loadState,
    moveNextRunToNewTimeZone,
    persistState,
    sanitizeState,
    setNextRunIfNeeded,
    toPublicState,
    type BackupSettingsState,
} from "./backupState";
import { decryptSecret, encryptSecret } from "./secretCrypto";
import { getCompanySettings } from "./companyManager";
import { sendAlertEmail } from "./alertEmail";
import { isEmailConfigured } from "./emailManager";
import { recordNotification } from "./notificationManager";

// Riesportazioni: mantengono un unico punto di import per rotte e test, indipendente
// da come il backup è suddiviso internamente.
export { BackupManagerError } from "./backupError";
export { getBackupDumpPath, getBackupSortKey, listBackupDumps, sortBackupFileNamesByAge } from "./backupFiles";
export {
    composeSmbErrorMessage,
    computeSmbFilesToDelete,
    isAlreadyExistsSmbError,
    testSmbConnection,
    type SmbConnectionConfig,
} from "./backupSmb";
export { restoreBackupFromExisting, restoreBackupFromUpload } from "./backupRestore";
export { exportBackupKey } from "./backupKey";
export type { BackupSettingsState } from "./backupState";

let schedulerStarted = false;
let schedulerTimer: NodeJS.Timeout | null = null;

export const getBackupSettings = async () => {
    const state = await loadState();
    return toPublicState(state);
};

type BackupSettingsInput = Pick<
    BackupSettingsState,
    | "autoEnabled"
    | "scheduleMode"
    | "frequencyDays"
    | "runAt"
    | "weekdays"
    | "intervalHours"
    | "windowStart"
    | "windowEnd"
    | "maxBackupsToKeep"
    | "notifyEmailOnFailure"
    | "smbEnabled"
    | "smbHost"
    | "smbShare"
    | "smbPath"
    | "smbDomain"
    | "smbPort"
    | "smbUsername"
> & { smbPassword?: string };

export const updateBackupSettings = async (input: BackupSettingsInput) => {
    const current = await loadState();
    // Un oggetto nuovo, non la cache modificata sul posto: `loadState` restituisce sempre lo
    // stesso oggetto in cache, quindi scrivere i campi direttamente su `current` (come faceva
    // prima) rendeva visibile allo scheduler un salvataggio ancora da validare, anche se le
    // verifiche qui sotto lo rifiutavano con un 400 (stesso bug corretto in
    // `updateEmailSettings` il 2026-09-18).
    const next: BackupSettingsState = sanitizeState({
        ...current,
        autoEnabled: input.autoEnabled,
        scheduleMode: input.scheduleMode,
        frequencyDays: input.frequencyDays,
        runAt: input.runAt,
        weekdays: input.weekdays,
        intervalHours: input.intervalHours,
        windowStart: input.windowStart,
        windowEnd: input.windowEnd,
        outputDir: getConfiguredOutputDir(),
        maxBackupsToKeep: input.maxBackupsToKeep,
        notifyEmailOnFailure: input.notifyEmailOnFailure,
        smbEnabled: input.smbEnabled,
        smbHost: input.smbHost.trim(),
        smbShare: input.smbShare.trim(),
        smbPath: input.smbPath.trim(),
        smbDomain: input.smbDomain.trim(),
        smbPort: input.smbPort,
        smbUsername: input.smbUsername.trim(),
        smbPasswordEncrypted: input.smbPassword ? await encryptSecret(input.smbPassword) : current.smbPasswordEncrypted,
    });

    if (next.smbEnabled && (!next.smbHost || !next.smbShare || !next.smbUsername)) {
        throw new BackupManagerError("Per abilitare la destinazione NAS specifica host, condivisione e utente", 400);
    }

    if (next.smbEnabled && !next.smbPasswordEncrypted) {
        throw new BackupManagerError("Specifica una password per la connessione al NAS", 400);
    }

    if (next.notifyEmailOnFailure && !(await isEmailConfigured())) {
        throw new BackupManagerError(
            "Per abilitare l'avviso email configura prima l'invio email nelle impostazioni",
            400
        );
    }

    setNextRunIfNeeded(next, new Date());
    await persistState(next);

    return await toPublicState(next);
};

/** Da chiamare dopo un cambio del fuso del laboratorio: vedi `moveNextRunToNewTimeZone`. */
export const refreshBackupSchedule = async (previousTimeZone: string) => {
    const state = await loadState();
    moveNextRunToNewTimeZone(state, previousTimeZone, new Date());
    await persistState(state);
};

// L'invio non deve mai far fallire il backup: se non riesce (SMTP giù, credenziali
// scadute...) l'errore resta solo nei log, la notifica in app è già stata registrata.
const sendBackupFailureEmail = async (title: string, message: string) => {
    try {
        const company = await getCompanySettings();

        await sendAlertEmail({
            subject: `${title} - ${company.name}`,
            text: `${title}\n\n${message}`,
        });
    } catch (error) {
        console.error("Invio email di avviso backup non riuscito:", error);
    }
};

/**
 * Segna l'email per questo errore come inviata e dice se va inviata adesso: solo la prima volta,
 * finché il problema non si risolve (`clearFailureAlert`). Sincrona e prima di ogni `await`, così
 * il segno finisce nello stato che `runBackupNow` salva.
 */
const markFailureAlert = (state: BackupSettingsState, dedupeKey: string) => {
    if (state.alertedFailures.includes(dedupeKey)) {
        return false;
    }

    state.alertedFailures = [...state.alertedFailures, dedupeKey];
    return true;
};

/**
 * Il problema per cui era partita l'email si è risolto: lo si dice con un'altra email, altrimenti
 * dopo il primo avviso non si saprebbe mai se il backup ha ripreso a funzionare.
 */
const clearFailureAlert = (state: BackupSettingsState, dedupeKey: string, title: string) => {
    if (!state.alertedFailures.includes(dedupeKey)) {
        return;
    }

    state.alertedFailures = state.alertedFailures.filter((key) => key !== dedupeKey);

    if (state.notifyEmailOnFailure) {
        void sendBackupFailureEmail(title, "Il problema segnalato in precedenza si è risolto.");
    }
};

// Un'esecuzione manuale ha gia' mostrato l'errore a chi l'ha lanciata; quella automatica
// gira di notte e senza notifica non la vedrebbe nessuno.
const notifyAutoBackupFailure = async (
    origin: "manual" | "auto",
    state: BackupSettingsState,
    dedupeKey: string,
    title: string,
    message: string
) => {
    if (origin !== "auto") {
        return;
    }

    const sendEmail = state.notifyEmailOnFailure && markFailureAlert(state, dedupeKey);

    await recordNotification({
        dedupeKey,
        title,
        message,
        link: "/settings?section=backup",
        severity: "warning",
    });

    // Volutamente senza await: questa funzione gira dentro il blocco try/finally che tiene il
    // lock del dump (vedi `runBackupNow`), e l'invio SMTP può metterci diversi secondi. Aspettarlo
    // qui significava tenere il lock — quindi bloccare qualunque altro dump o ripristino — per
    // tutta la sua durata. `sendBackupFailureEmail` ha già il proprio try/catch, quindi un
    // eventuale errore non genera una promise rifiutata senza gestore.
    if (sendEmail) {
        void sendBackupFailureEmail(title, message);
    }
};

/** Le fasi di un dump, nell'ordine: le mostra la finestra di avanzamento (vedi `backupRun.ts`). */
export type BackupPhase = "export" | "archive" | "smb" | "cleanup";

// Dopo il tentativo sul NAS `smbLastStatus` è già quello di questa esecuzione.
const smbStatusOf = (state: { smbLastStatus: "idle" | "success" | "failed" }) =>
    state.smbLastStatus === "idle" ? null : state.smbLastStatus;

/** Se la copia sul NAS è attiva, senza decifrare la password (per l'avviso nel tab File). */
export const isNasEnabled = async () => {
    const state = await loadState();
    return state.smbEnabled && Boolean(state.smbPasswordEncrypted);
};

/** La connessione al NAS delle impostazioni, o null se la copia sul NAS è spenta. */
export const getNasConfig = async (): Promise<SmbConnectionConfig | null> => {
    const state = await loadState();

    if (!state.smbEnabled || !state.smbPasswordEncrypted) {
        return null;
    }

    return {
        host: state.smbHost,
        share: state.smbShare,
        path: state.smbPath,
        domain: state.smbDomain,
        port: state.smbPort,
        username: state.smbUsername,
        password: await decryptSecret(state.smbPasswordEncrypted),
    };
};

/**
 * Un problema di un lavoro collegato al backup (la copia dei file dei clienti sul NAS): notifica
 * in app e, se attiva, l'email, una volta sola finché non si risolve, come per i backup.
 */
export const reportBackupProblem = async (dedupeKey: string, title: string, message: string) => {
    const state = await loadState();
    const sendEmail = state.notifyEmailOnFailure && markFailureAlert(state, dedupeKey);

    await recordNotification({ dedupeKey, title, message, link: "/settings?section=backup", severity: "warning" });

    if (sendEmail) {
        await persistState(state);
        void sendBackupFailureEmail(title, message);
    }
};

export const resolveBackupProblem = async (dedupeKey: string, title: string) => {
    const state = await loadState();

    if (!state.alertedFailures.includes(dedupeKey)) {
        return;
    }

    clearFailureAlert(state, dedupeKey, title);
    await persistState(state);
};

/**
 * Lavoro da far partire dopo ogni backup riuscito, fuori dal lock del dump: la copia dei file dei
 * clienti sul NAS. Registrato da `index.ts` e non importato qui, per non legare il backup a quel
 * modulo (che a sua volta usa questo).
 */
let afterBackupHook: (() => void) | null = null;

export const setAfterBackupHook = (hook: (() => void) | null) => {
    afterBackupHook = hook;
};

export const runBackupNow = async (origin: "manual" | "auto", onPhase?: (phase: BackupPhase) => void) => {
    const state = await loadState();

    if (origin === "auto" && !state.autoEnabled) {
        throw new BackupManagerError("Il dump automatico non e abilitato nelle impostazioni", 400);
    }

    assertNoOperationInProgress();

    beginDump();
    const now = new Date();
    let succeeded = false;

    try {
        const outputPath = buildArchiveFilePath(getConfiguredOutputDir(), now);
        await createBackupArchive(outputPath, onPhase);

        state.lastRunAt = now.toISOString();
        state.lastRunStatus = "success";
        state.lastRunOrigin = origin;
        state.lastError = null;
        state.lastDumpPath = outputPath;

        let message = origin === "manual" ? "Dump completato con successo" : "Dump automatico completato";

        // La copia sul NAS viene prima della pulizia: la finestra di avanzamento mostra le fasi
        // in quest'ordine, e una pulizia che fallisce non deve impedire la copia del dump nuovo.
        // La pulizia dei vecchi backup sul NAS, che segue la copia, resta nella fase "smb".
        if (state.smbEnabled && state.smbPasswordEncrypted) {
            onPhase?.("smb");
            try {
                const smbConfig: SmbConnectionConfig = {
                    host: state.smbHost,
                    share: state.smbShare,
                    path: state.smbPath,
                    domain: state.smbDomain,
                    port: state.smbPort,
                    username: state.smbUsername,
                    password: await decryptSecret(state.smbPasswordEncrypted),
                };

                await uploadDumpToSmb(smbConfig, outputPath);

                state.smbLastRunAt = now.toISOString();
                state.smbLastStatus = "success";
                state.smbLastError = null;
                clearFailureAlert(state, "backup:auto-nas-failed", "Copia del backup su NAS di nuovo riuscita");

                try {
                    await pruneOldSmbBackups(smbConfig, state.maxBackupsToKeep);
                    clearFailureAlert(
                        state,
                        "backup:auto-nas-prune-failed",
                        "Pulizia dei vecchi backup sul NAS di nuovo riuscita"
                    );
                } catch (pruneError) {
                    const pruneMessage =
                        pruneError instanceof Error
                            ? pruneError.message
                            : "Errore durante la pulizia dei backup sul NAS";
                    message = `${message}, ma la pulizia dei vecchi backup sul NAS non e riuscita: ${pruneMessage}`;

                    await notifyAutoBackupFailure(
                        origin,
                        state,
                        "backup:auto-nas-prune-failed",
                        "Pulizia dei vecchi backup sul NAS non riuscita",
                        pruneMessage
                    );
                }
            } catch (smbError) {
                const smbMessage = smbError instanceof Error ? smbError.message : "Errore durante la copia su NAS";
                state.smbLastRunAt = now.toISOString();
                state.smbLastStatus = "failed";
                state.smbLastError = smbMessage;
                message = `${message}, ma la copia su NAS non e riuscita: ${smbMessage}`;

                await notifyAutoBackupFailure(
                    origin,
                    state,
                    "backup:auto-nas-failed",
                    "Copia del backup su NAS non riuscita",
                    smbMessage
                );
            }
        }

        onPhase?.("cleanup");
        await pruneOldBackups(getConfiguredOutputDir(), state.maxBackupsToKeep);
        clearFailureAlert(state, "backup:auto-failed", "Backup automatico di nuovo riuscito");

        // Dopo la pulizia e non prima: se questa fallisce, il catch registra l'esecuzione come
        // fallita, e un successo già registrato avrebbe lasciato due voci per un backup solo.
        recordRun(state, {
            at: now.toISOString(),
            status: "success",
            origin,
            nas: state.smbEnabled && state.smbPasswordEncrypted ? smbStatusOf(state) : null,
        });

        setNextRunIfNeeded(state, now);
        await persistState(state);
        succeeded = true;

        return {
            ...(await toPublicState(state)),
            message,
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : "Errore durante il dump database";
        state.lastRunAt = now.toISOString();
        state.lastRunStatus = "failed";
        state.lastRunOrigin = origin;
        state.lastError = message;
        recordRun(state, { at: now.toISOString(), status: "failed", origin, nas: null });
        setNextRunIfNeeded(state, now);
        // Prima del salvataggio: il segno dell'email inviata deve finire nel file, altrimenti al
        // riavvio del backend l'email ripartirebbe al primo errore successivo. `recordNotification`
        // non lancia (registra l'errore e basta), quindi il salvataggio non viene saltato.
        await notifyAutoBackupFailure(origin, state, "backup:auto-failed", "Backup automatico non riuscito", message);
        await persistState(state);

        throw error;
    } finally {
        endDump();

        // Dopo `endDump`: la prima copia di molti GB può durare ore e non deve bloccare un altro
        // backup o un ripristino. Il lavoro gestisce da sé errori e notifiche.
        if (succeeded) {
            afterBackupHook?.();
        }
    }
};

export const startBackupScheduler = () => {
    if (schedulerStarted) {
        return;
    }

    schedulerStarted = true;

    schedulerTimer = setInterval(() => {
        void (async () => {
            if (isDumpInProgress()) {
                return;
            }

            try {
                const state = await loadState();

                if (!state.autoEnabled || !state.nextRunAt) {
                    return;
                }

                const now = new Date();
                const nextRunAt = new Date(state.nextRunAt);

                if (Number.isNaN(nextRunAt.getTime()) || now.getTime() < nextRunAt.getTime()) {
                    return;
                }

                await runBackupNow("auto");
            } catch (error) {
                console.error("Errore scheduler dump database:", error);
            }
        })();
    }, 60 * 1000);

    schedulerTimer.unref();
};

export const stopBackupScheduler = () => {
    if (!schedulerTimer) {
        return;
    }

    clearInterval(schedulerTimer);
    schedulerTimer = null;
    schedulerStarted = false;
};
