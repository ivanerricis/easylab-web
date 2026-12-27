/**
 * Impostazioni del backup: forma dello stato persistito in data/backup-settings.json,
 * validazione in lettura, cache in memoria e proiezione verso il frontend.
 */
import { BackupManagerError } from "./backupError";
import {
    backupSettingsFileName,
    defaultMaxBackupsToKeep,
    defaultOutputDir,
    getConfiguredOutputDir,
} from "./backupFiles";
import { createJsonSettingsStore } from "./jsonSettingsStore";
import { defaultSmbPort, type SmbConnectionConfig } from "./backupSmb";
import { decryptSecret } from "./secretCrypto";
import { isEmailConfigured, isStoredEmailPasswordUsable } from "./emailManager";

/**
 * Un'esecuzione del backup, per la striscia degli ultimi 30 giorni nelle impostazioni. `nas` è
 * l'esito della copia sul NAS, `null` se quella volta la copia non era attiva.
 */
export type BackupRunRecord = {
    at: string;
    status: "success" | "failed";
    origin: "manual" | "auto";
    nas: "success" | "failed" | null;
};

/** L'ultima prova di un backup, a mano o mensile: vedi `backupRestoreTest.ts`. */
export type RestoreTestRecord = {
    at: string;
    fileName: string;
    origin: "manual" | "auto";
    status: "running" | "success" | "failed";
    error: string | null;
    /** Quanti ne ha trovati nel backup, `null` se la prova non è arrivata a contarli. */
    customers: number | null;
    interventions: number | null;
};

/**
 * Quanti giorni di esecuzioni tenere: la striscia delle impostazioni ne mostra 30. Il conto è a
 * giorni e non a esecuzioni, perché con i backup a ore 60 voci coprivano due giorni e mezzo.
 */
export const runHistoryDays = 31;
/** Tetto di sicurezza al file: 30 giorni di backup ogni ora, più qualche manuale. */
export const maxRunHistory = 800;

export type BackupScheduleMode = "days" | "hours";

export type BackupSettingsState = {
    autoEnabled: boolean;
    /** "days": ogni `frequencyDays` giorni alle `runAt`. "hours": nei `weekdays`, ogni `intervalHours` ore da `windowStart` a `windowEnd`. */
    scheduleMode: BackupScheduleMode;
    frequencyDays: number;
    runAt: string;
    /** Giorni della settimana come `Date.getDay()`: 0 domenica, 1 lunedì, ... 6 sabato. */
    weekdays: number[];
    intervalHours: number;
    windowStart: string;
    windowEnd: string;
    outputDir: string;
    maxBackupsToKeep: number;
    nextRunAt: string | null;
    lastRunAt: string | null;
    lastRunStatus: "idle" | "success" | "failed";
    /** Chi ha avviato l'ultima esecuzione: serve ad avvisare solo sui fallimenti non presidiati. */
    lastRunOrigin: "manual" | "auto" | null;
    lastError: string | null;
    lastDumpPath: string | null;
    /** Avvisa via email (oltre alla notifica in app) quando un backup automatico fallisce. */
    notifyEmailOnFailure: boolean;
    /**
     * Gli errori per cui è già partita l'email (chiavi come "backup:auto-failed"): la successiva
     * parte solo quando il problema si risolve. Con i backup a ore un NAS spento avrebbe mandato
     * un'email ogni ora.
     */
    alertedFailures: string[];
    smbEnabled: boolean;
    smbHost: string;
    smbShare: string;
    smbPath: string;
    smbDomain: string;
    smbPort: number;
    smbUsername: string;
    smbPasswordEncrypted: string | null;
    smbLastRunAt: string | null;
    smbLastStatus: "idle" | "success" | "failed";
    smbLastError: string | null;
    lastRestoreAt: string | null;
    lastRestoreStatus: "idle" | "success" | "failed";
    lastRestoreError: string | null;
    lastRestoreFileName: string | null;
    restoreTest: RestoreTestRecord | null;
    /** Quando parte la prossima prova mensile. */
    nextRestoreTestAt: string | null;
    /** Le ultime esecuzioni, dalla più vecchia alla più recente (al massimo `maxRunHistory`). */
    runHistory: BackupRunRecord[];
};

export const defaultState: BackupSettingsState = {
    autoEnabled: false,
    scheduleMode: "days",
    frequencyDays: 1,
    runAt: "02:00",
    weekdays: [1, 2, 3, 4, 5, 6],
    intervalHours: 2,
    windowStart: "08:00",
    windowEnd: "20:00",
    outputDir: defaultOutputDir,
    maxBackupsToKeep: defaultMaxBackupsToKeep,
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "idle",
    lastRunOrigin: null,
    lastError: null,
    lastDumpPath: null,
    notifyEmailOnFailure: false,
    alertedFailures: [],
    smbEnabled: false,
    smbHost: "",
    smbShare: "",
    smbPath: "",
    smbDomain: "",
    smbPort: defaultSmbPort,
    smbUsername: "",
    smbPasswordEncrypted: null,
    smbLastRunAt: null,
    smbLastStatus: "idle",
    smbLastError: null,
    lastRestoreAt: null,
    lastRestoreStatus: "idle",
    lastRestoreError: null,
    lastRestoreFileName: null,
    restoreTest: null,
    nextRestoreTestAt: null,
    runHistory: [],
};

const sanitizeRestoreTest = (input: unknown): RestoreTestRecord | null => {
    if (typeof input !== "object" || input === null) {
        return null;
    }

    const test = input as Partial<RestoreTestRecord>;

    if (
        typeof test.at !== "string" ||
        Number.isNaN(new Date(test.at).getTime()) ||
        typeof test.fileName !== "string" ||
        (test.status !== "running" && test.status !== "success" && test.status !== "failed")
    ) {
        return null;
    }

    return {
        at: test.at,
        fileName: test.fileName,
        origin: test.origin === "auto" ? "auto" : "manual",
        status: test.status,
        error: typeof test.error === "string" ? test.error : null,
        customers: typeof test.customers === "number" ? test.customers : null,
        interventions: typeof test.interventions === "number" ? test.interventions : null,
    };
};

const sanitizeRunHistory = (input: unknown): BackupRunRecord[] => {
    if (!Array.isArray(input)) {
        return [];
    }

    const runs = input
        .filter(
            (entry): entry is BackupRunRecord =>
                typeof entry === "object" &&
                entry !== null &&
                typeof entry.at === "string" &&
                !Number.isNaN(new Date(entry.at).getTime()) &&
                (entry.status === "success" || entry.status === "failed") &&
                (entry.origin === "manual" || entry.origin === "auto") &&
                (entry.nas === "success" || entry.nas === "failed" || entry.nas === null)
        )
        .map(({ at, status, origin, nas }) => ({ at, status, origin, nas }));

    return trimRunHistory(runs);
};

// Tiene i `runHistoryDays` giorni prima dell'esecuzione più recente (non di "adesso": il risultato
// non dipende da quando si legge il file), con `maxRunHistory` come tetto.
const trimRunHistory = (runs: BackupRunRecord[]) => {
    const last = runs.at(-1);

    if (!last) {
        return runs;
    }

    const oldestKept = new Date(last.at).getTime() - runHistoryDays * 24 * 60 * 60 * 1000;

    return runs.filter((run) => new Date(run.at).getTime() > oldestKept).slice(-maxRunHistory);
};

/** Aggiunge un'esecuzione allo storico, scartando quelle più vecchie di `runHistoryDays` giorni. */
export const recordRun = (state: BackupSettingsState, run: BackupRunRecord) => {
    state.runHistory = trimRunHistory([...state.runHistory, run]);
};

const timePattern = /^([01]\d|2[0-3]):([0-5]\d)$/;

const parseRunTime = (runAt: string) => {
    const match = runAt.match(timePattern);

    if (!match) {
        throw new BackupManagerError("Formato orario non valido. Usa HH:mm", 400);
    }

    return {
        hours: Number(match[1]),
        minutes: Number(match[2]),
    };
};

const toMinutes = (time: string) => {
    const { hours, minutes } = parseRunTime(time);
    return hours * 60 + minutes;
};

type ScheduleFields = Pick<
    BackupSettingsState,
    "scheduleMode" | "frequencyDays" | "runAt" | "weekdays" | "intervalHours" | "windowStart" | "windowEnd"
>;

/**
 * Gli orari di un giorno con la pianificazione a ore: da `windowStart` ogni `intervalHours` ore,
 * fino a `windowEnd` compreso. Ogni giorno riparte da `windowStart`, così gli orari non scivolano.
 */
export const listHourlyRunTimes = (schedule: Pick<ScheduleFields, "intervalHours" | "windowStart" | "windowEnd">) => {
    const start = toMinutes(schedule.windowStart);
    const end = toMinutes(schedule.windowEnd);
    const times: number[] = [];

    for (let minute = start; minute <= end; minute += schedule.intervalHours * 60) {
        times.push(minute);
    }

    return times;
};

// Il primo orario dopo `referenceDate` nei giorni scelti. L'orario si compone con l'ora locale di
// `Date` (cioè `TZ`), come per la pianificazione a giorni: un cambio dell'ora legale non sposta gli
// orari. Una settimana e un giorno bastano a trovarne uno, se almeno un giorno è scelto.
const computeNextHourlyRunAt = (referenceDate: Date, schedule: ScheduleFields) => {
    const times = listHourlyRunTimes(schedule);

    for (let offset = 0; offset <= 7; offset++) {
        const day = new Date(referenceDate);
        day.setHours(0, 0, 0, 0);
        day.setDate(day.getDate() + offset);

        if (!schedule.weekdays.includes(day.getDay())) {
            continue;
        }

        for (const minute of times) {
            const candidate = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, minute, 0, 0);

            if (candidate.getTime() > referenceDate.getTime()) {
                return candidate.toISOString();
            }
        }
    }

    return null;
};

const computeNextRunAt = (referenceDate: Date, schedule: ScheduleFields) => {
    if (schedule.scheduleMode === "hours") {
        return computeNextHourlyRunAt(referenceDate, schedule);
    }

    const { frequencyDays, runAt } = schedule;
    const { hours, minutes } = parseRunTime(runAt);
    const candidate = new Date(referenceDate);
    candidate.setSeconds(0, 0);
    candidate.setHours(hours, minutes, 0, 0);

    if (candidate.getTime() <= referenceDate.getTime()) {
        candidate.setDate(candidate.getDate() + frequencyDays);
    }

    return candidate.toISOString();
};

/**
 * Dopo un cambio di fuso: il prossimo backup tiene il giorno che aveva nel fuso precedente e
 * passa all'orario impostato nel nuovo. Ricalcolarlo da "adesso" avrebbe spostato anche il
 * giorno, e con una frequenza di più giorni saltato un backup. Se quell'istante è già passato si
 * riparte dal calcolo normale. Va chiamata con il processo già nel fuso nuovo (`TZ`), perché
 * l'orario si compone con l'ora locale di `Date`, come in `computeNextRunAt`.
 */
export const moveNextRunToNewTimeZone = (state: BackupSettingsState, previousTimeZone: string, now: Date) => {
    // A ore il prossimo backup è al massimo poche ore più in là: ricalcolarlo da adesso non ne
    // salta nessuno di importante.
    if (!state.autoEnabled || !state.nextRunAt || state.scheduleMode === "hours") {
        setNextRunIfNeeded(state, now);
        return;
    }

    const previousNextRun = new Date(state.nextRunAt);

    if (Number.isNaN(previousNextRun.getTime())) {
        setNextRunIfNeeded(state, now);
        return;
    }

    // "en-CA" scrive le date come YYYY-MM-DD.
    const [year, month, day] = new Intl.DateTimeFormat("en-CA", {
        timeZone: previousTimeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    })
        .format(previousNextRun)
        .split("-")
        .map(Number);
    const { hours, minutes } = parseRunTime(state.runAt);
    const candidate = new Date(year, month - 1, day, hours, minutes, 0, 0);

    if (candidate.getTime() <= now.getTime()) {
        setNextRunIfNeeded(state, now);
        return;
    }

    state.nextRunAt = candidate.toISOString();
};

export const setNextRunIfNeeded = (state: BackupSettingsState, reference: Date) => {
    if (state.autoEnabled) {
        state.nextRunAt = computeNextRunAt(reference, state);
        return;
    }

    state.nextRunAt = null;
};

export const sanitizeState = (input: Partial<BackupSettingsState>): BackupSettingsState => {
    const frequencyDays = Number(input.frequencyDays ?? defaultState.frequencyDays);
    const runAt = typeof input.runAt === "string" ? input.runAt : defaultState.runAt;
    const maxBackupsToKeep = Number(input.maxBackupsToKeep ?? defaultState.maxBackupsToKeep);
    const smbPort = Number(input.smbPort ?? defaultState.smbPort);

    if (!Number.isInteger(frequencyDays) || frequencyDays <= 0 || frequencyDays > 365) {
        throw new BackupManagerError("La frequenza deve essere tra 1 e 365 giorni", 400);
    }

    // I file scritti prima della pianificazione a ore non hanno questi campi: valgono i predefiniti,
    // con la modalità "days", cioè la pianificazione di prima. Vale anche per gli archivi vecchi
    // ripristinati, che portano con sé il loro backup-settings.json.
    const scheduleMode: BackupScheduleMode = input.scheduleMode === "hours" ? "hours" : "days";
    const weekdays = Array.isArray(input.weekdays)
        ? [...new Set(input.weekdays.map(Number))].sort((a, b) => a - b)
        : defaultState.weekdays;
    const intervalHours = Number(input.intervalHours ?? defaultState.intervalHours);
    const windowStart = typeof input.windowStart === "string" ? input.windowStart : defaultState.windowStart;
    const windowEnd = typeof input.windowEnd === "string" ? input.windowEnd : defaultState.windowEnd;

    if (weekdays.length === 0 || weekdays.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
        throw new BackupManagerError("Scegli almeno un giorno della settimana", 400);
    }

    if (!Number.isInteger(intervalHours) || intervalHours < 1 || intervalHours > 12) {
        throw new BackupManagerError("L'intervallo deve essere tra 1 e 12 ore", 400);
    }

    if (toMinutes(windowStart) >= toMinutes(windowEnd)) {
        throw new BackupManagerError("L'orario di fine deve venire dopo quello di inizio", 400);
    }

    if (!Number.isInteger(maxBackupsToKeep) || maxBackupsToKeep <= 0 || maxBackupsToKeep > 365) {
        throw new BackupManagerError("Il numero di backup da mantenere deve essere tra 1 e 365", 400);
    }

    if (!Number.isInteger(smbPort) || smbPort <= 0 || smbPort > 65535) {
        throw new BackupManagerError("La porta SMB deve essere un numero valido", 400);
    }

    parseRunTime(runAt);

    return {
        autoEnabled: Boolean(input.autoEnabled ?? defaultState.autoEnabled),
        scheduleMode,
        frequencyDays,
        runAt,
        weekdays,
        intervalHours,
        windowStart,
        windowEnd,
        outputDir: getConfiguredOutputDir(),
        maxBackupsToKeep,
        nextRunAt: typeof input.nextRunAt === "string" ? input.nextRunAt : null,
        lastRunAt: typeof input.lastRunAt === "string" ? input.lastRunAt : null,
        lastRunStatus:
            input.lastRunStatus === "success" || input.lastRunStatus === "failed" || input.lastRunStatus === "idle"
                ? input.lastRunStatus
                : defaultState.lastRunStatus,
        lastRunOrigin: input.lastRunOrigin === "manual" || input.lastRunOrigin === "auto" ? input.lastRunOrigin : null,
        lastError: typeof input.lastError === "string" ? input.lastError : null,
        lastDumpPath: typeof input.lastDumpPath === "string" ? input.lastDumpPath : null,
        notifyEmailOnFailure: Boolean(input.notifyEmailOnFailure ?? defaultState.notifyEmailOnFailure),
        alertedFailures: Array.isArray(input.alertedFailures)
            ? input.alertedFailures.filter((key): key is string => typeof key === "string")
            : [],
        smbEnabled: Boolean(input.smbEnabled ?? defaultState.smbEnabled),
        smbHost: typeof input.smbHost === "string" ? input.smbHost.trim() : defaultState.smbHost,
        smbShare: typeof input.smbShare === "string" ? input.smbShare.trim() : defaultState.smbShare,
        smbPath: typeof input.smbPath === "string" ? input.smbPath.trim() : defaultState.smbPath,
        smbDomain: typeof input.smbDomain === "string" ? input.smbDomain.trim() : defaultState.smbDomain,
        smbPort,
        smbUsername: typeof input.smbUsername === "string" ? input.smbUsername.trim() : defaultState.smbUsername,
        smbPasswordEncrypted: typeof input.smbPasswordEncrypted === "string" ? input.smbPasswordEncrypted : null,
        smbLastRunAt: typeof input.smbLastRunAt === "string" ? input.smbLastRunAt : null,
        smbLastStatus:
            input.smbLastStatus === "success" || input.smbLastStatus === "failed" || input.smbLastStatus === "idle"
                ? input.smbLastStatus
                : defaultState.smbLastStatus,
        smbLastError: typeof input.smbLastError === "string" ? input.smbLastError : null,
        lastRestoreAt: typeof input.lastRestoreAt === "string" ? input.lastRestoreAt : null,
        lastRestoreStatus:
            input.lastRestoreStatus === "success" ||
            input.lastRestoreStatus === "failed" ||
            input.lastRestoreStatus === "idle"
                ? input.lastRestoreStatus
                : defaultState.lastRestoreStatus,
        lastRestoreError: typeof input.lastRestoreError === "string" ? input.lastRestoreError : null,
        lastRestoreFileName: typeof input.lastRestoreFileName === "string" ? input.lastRestoreFileName : null,
        restoreTest: sanitizeRestoreTest(input.restoreTest),
        nextRestoreTestAt: typeof input.nextRestoreTestAt === "string" ? input.nextRestoreTestAt : null,
        runHistory: sanitizeRunHistory(input.runHistory),
    };
};

// Chi chiama modifica lo stato caricato sul posto e poi lo salva: `load` restituisce sempre lo
// stesso oggetto della cache, quindi le modifiche restano visibili anche prima del salvataggio.
const store = createJsonSettingsStore({
    fileName: backupSettingsFileName,
    defaults: defaultState,
    sanitize: sanitizeState,
});

export const persistState = store.save;

export const loadState = store.load;

/** Da chiamare quando backup-settings.json è cambiato sotto la cache (es. dopo un ripristino). */
export const invalidateBackupStateCache = store.invalidate;

/** La connessione al NAS delle impostazioni, o null se la copia sul NAS è spenta. */
export const nasConfigFromState = async (state: BackupSettingsState): Promise<SmbConnectionConfig | null> => {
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
 * Dove finiscono le copie, in forma confrontabile: barre, spazi e maiuscole del nome host non
 * fanno una destinazione diversa. Condivisione e cartella restano sensibili alle maiuscole: nel
 * dubbio si ricopia, che non fa danni.
 */
export const nasDestinationKey = (state: Pick<BackupSettingsState, "smbHost" | "smbShare" | "smbPath" | "smbPort">) => {
    const clean = (value: string) =>
        value
            .trim()
            .split(/[\\/]+/)
            .filter(Boolean)
            .join("/");

    return JSON.stringify([
        clean(state.smbHost).toLowerCase(),
        clean(state.smbShare),
        clean(state.smbPath),
        state.smbPort,
    ]);
};

// I segreti sono cifrati con data/secret.key, esclusa dai backup di proposito. Su una
// macchina con chiave diversa restano illeggibili: va detto subito e per iscritto,
// invece di lasciarlo scoprire al primo invio email o al primo upload su NAS.
export const findSecretsToReconfigure = async (state: BackupSettingsState) => {
    const toReconfigure: string[] = [];

    if (!(await isStoredEmailPasswordUsable())) {
        toReconfigure.push("Password email (SMTP)");
    }

    if (state.smbPasswordEncrypted) {
        try {
            await decryptSecret(state.smbPasswordEncrypted);
        } catch {
            toReconfigure.push("Password NAS (SMB)");
        }
    }

    return toReconfigure;
};

export type BackupSettingsPublic = Omit<BackupSettingsState, "smbPasswordEncrypted"> & {
    smbPasswordSet: boolean;
    /** Segreti che con la chiave presente non sono leggibili e vanno reinseriti. */
    restoreSecretsToReconfigure: string[];
    /** Determina se la checkbox di avviso email può essere attivata dal frontend. */
    emailConfigured: boolean;
};

// Calcolato a ogni lettura invece di essere persistito: così l'avviso sparisce da
// solo appena la password viene reinserita, senza doverlo azzerare esplicitamente
// da ogni punto che salva le impostazioni.
export const toPublicState = async (state: BackupSettingsState): Promise<BackupSettingsPublic> => {
    const { smbPasswordEncrypted, ...rest } = state;

    return {
        ...rest,
        smbPasswordSet: Boolean(smbPasswordEncrypted),
        restoreSecretsToReconfigure: await findSecretsToReconfigure(state),
        emailConfigured: await isEmailConfigured(),
    };
};
