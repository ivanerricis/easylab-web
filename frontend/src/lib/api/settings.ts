import { api } from "./client";
import type { PaginatedResponse } from "./client";

/** Un'esecuzione del backup; `nas` è `null` se quella volta la copia sul NAS non era attiva. */
export type BackupRunRecordDto = {
    at: string;
    status: "success" | "failed";
    origin: "manual" | "auto";
    nas: "success" | "failed" | null;
};

/** L'ultima prova di un backup in un database temporaneo, a mano o mensile. */
export type RestoreTestDto = {
    at: string;
    fileName: string;
    origin: "manual" | "auto";
    status: "running" | "success" | "failed";
    error: string | null;
    customers: number | null;
    interventions: number | null;
};

/** "days": ogni N giorni a un orario. "hours": nei giorni scelti, ogni N ore in una fascia. */
export type BackupScheduleMode = "days" | "hours";

export type BackupSettingsDto = {
    autoEnabled: boolean;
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
    /** Chi ha avviato l'ultima esecuzione: i fallimenti automatici non li ha visti nessuno. */
    lastRunOrigin: "manual" | "auto" | null;
    lastError: string | null;
    lastDumpPath: string | null;
    /** Avvisa via email (oltre alla notifica in app) quando un backup automatico fallisce. */
    notifyEmailOnFailure: boolean;
    /** True se le impostazioni email sono configurate e la checkbox può essere attivata. */
    emailConfigured: boolean;
    smbEnabled: boolean;
    smbHost: string;
    smbShare: string;
    smbPath: string;
    smbDomain: string;
    smbPort: number;
    smbUsername: string;
    smbPasswordSet: boolean;
    smbLastRunAt: string | null;
    smbLastStatus: "idle" | "success" | "failed";
    smbLastError: string | null;
    lastRestoreAt: string | null;
    lastRestoreStatus: "idle" | "success" | "failed";
    lastRestoreError: string | null;
    lastRestoreFileName: string | null;
    restoreTest: RestoreTestDto | null;
    nextRestoreTestAt: string | null;
    /** Segreti che il ripristino non ha potuto rileggere e vanno reinseriti a mano. */
    restoreSecretsToReconfigure: string[];
    /** Le ultime esecuzioni, dalla più vecchia: la striscia degli ultimi 30 giorni. */
    runHistory: BackupRunRecordDto[];
};

export type BackupSettingsInput = Pick<
    BackupSettingsDto,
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

export const getBackupSettings = async () => (await api.get<BackupSettingsDto>("/settings/backup")).data;

export const updateBackupSettings = async (payload: BackupSettingsInput) =>
    (await api.put<BackupSettingsDto>("/settings/backup", payload)).data;

/** Un dump lanciato a mano, che gira in background: vedi services/backupRun.ts nel backend. */
export type BackupRunDto = {
    id: number;
    status: "running" | "success" | "failed";
    phase: "export" | "archive" | "smb" | "cleanup" | null;
    smbEnabled: boolean;
    startedAt: string;
    finishedAt: string | null;
    message: string | null;
    error: string | null;
    smbStatus: "idle" | "success" | "failed" | null;
    dumpFileName: string | null;
    dumpSizeBytes: number | null;
};

export const runBackupNow = async () => (await api.post<BackupRunDto>("/settings/backup/run")).data;

export const getBackupRun = async () => (await api.get<{ run: BackupRunDto | null }>("/settings/backup/run")).data.run;

/** Una prova in corso o appena finita: vedi services/backupRestoreTest.ts nel backend. */
export type RestoreTestRunDto = {
    id: number;
    fileName: string;
    status: "running" | "success" | "failed";
    phase: "open" | "load" | "check";
    error: string | null;
    customers: number | null;
    interventions: number | null;
};

export const startRestoreTest = async (fileName: string) =>
    (await api.post<RestoreTestRunDto>("/settings/backup/test", { fileName })).data;

export const getRestoreTestRun = async () =>
    (await api.get<{ run: RestoreTestRunDto | null }>("/settings/backup/test")).data.run;

type SmbConnectionTestInput = {
    host: string;
    share: string;
    path: string;
    domain: string;
    port: number;
    username: string;
    password: string;
};

export const testSmbConnection = async (payload: SmbConnectionTestInput) =>
    (await api.post<{ message: string }>("/settings/backup/smb/test", payload)).data;

export type BackupDumpFileDto = {
    fileName: string;
    sizeBytes: number;
    createdAt: string;
};

export const listBackupDumps = async () => (await api.get<BackupDumpFileDto[]>("/settings/backup/list")).data;

export const getBackupDumpDownloadUrl = (fileName: string) =>
    api.getUri({ url: `/settings/backup/download/${encodeURIComponent(fileName)}` });

type RestoreBackupResult = BackupSettingsDto & { message: string };

/**
 * `password` è quella dell'admin: il server la chiede di nuovo prima di sostituire il database,
 * come per le altre operazioni che non si annullano.
 */
export const restoreBackupFromExisting = async (
    fileName: string,
    resetSchema: boolean,
    password: string,
    backupKey?: string,
    allowUnencrypted = false
) =>
    (
        await api.post<RestoreBackupResult>("/settings/backup/restore", {
            fileName,
            resetSchema,
            password,
            ...(backupKey ? { backupKey } : {}),
            ...(allowUnencrypted ? { allowUnencrypted } : {}),
        })
    ).data;

export const restoreBackupFromUpload = async (
    file: File,
    resetSchema: boolean,
    password: string,
    backupKey?: string,
    allowUnencrypted = false
) => {
    const formData = new FormData();
    formData.append("dump", file);
    formData.append("resetSchema", String(resetSchema));
    formData.append("password", password);

    if (backupKey) {
        formData.append("backupKey", backupKey);
    }

    if (allowUnencrypted) {
        formData.append("allowUnencrypted", "true");
    }

    return (await api.post<RestoreBackupResult>("/settings/backup/restore/upload", formData)).data;
};

/** La copia dei file dei clienti sul NAS: vedi services/customerFilesNas.ts nel backend. */
export type CustomerFilesNasStatusDto = {
    nasEnabled: boolean;
    active: number;
    copied: number;
    pending: number;
    activeBytes: number;
    pendingBytes: number;
    /** File attivi che non ci sono sul disco del server: si rimettono con il recupero. */
    missingOnDisk: number;
    activity: { kind: "sync" | "recover"; startedAt: string; done: number; total: number | null } | null;
    lastSync: {
        at: string;
        status: "success" | "failed";
        copied: number;
        missingOnDisk: number;
        error: string | null;
    } | null;
    lastRecover: {
        at: string;
        status: "success" | "failed";
        recovered: number;
        notOnNas: number;
        error: string | null;
    } | null;
    purgeAfterDays: number;
};

export const getCustomerFilesNasStatus = async () =>
    (await api.get<CustomerFilesNasStatusDto>("/settings/backup/customer-files")).data;

export const syncCustomerFilesToNas = async () =>
    (await api.post<CustomerFilesNasStatusDto>("/settings/backup/customer-files/sync")).data;

export const recoverCustomerFilesFromNas = async () =>
    (await api.post<CustomerFilesNasStatusDto>("/settings/backup/customer-files/recover")).data;

/** Chiave che cifra l'archivio di backup: va esportata e conservata altrove, perché non
 * viene mai inclusa nell'archivio stesso (vedi backend/src/services/backupKey.ts). Richiede
 * di nuovo la password, come il ripristino: vedi backend/src/routes/settings.ts. */
export const getBackupKey = async (password: string) =>
    (await api.post<{ key: string }>("/settings/backup/key", { password })).data;

type LogoStatusDto = {
    hasCustomLogo: boolean;
    updatedAt: string | null;
};

export const getLogoStatus = async () => (await api.get<LogoStatusDto>("/settings/logo")).data;

export const uploadLogo = async (file: File) => {
    const formData = new FormData();
    formData.append("logo", file);

    return (await api.post<LogoStatusDto>("/settings/logo", formData)).data;
};

export const resetLogo = async () => (await api.delete<LogoStatusDto>("/settings/logo")).data;

export type LogFileDto = {
    dayKey: string;
    sizeBytes: number;
    updatedAt: string;
};

export type LogEntryDto = {
    timestamp: string;
    ip: string;
    user: string;
    action: string;
    status: number;
    error: string | null;
};

export const listLogFiles = async () => (await api.get<LogFileDto[]>("/settings/logs")).data;

type ListLogEntriesParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    /**
     * Annulla la richiesta quando il chiamante la supera con una più recente o smonta la
     * pagina: senza, il server porta comunque a termine una lista che nessuno leggerà.
     * Lo fornisce `usePaginatedRows`.
     */
    signal?: AbortSignal;
};

export const listLogEntries = async (dayKey: string, params: ListLogEntriesParams = {}) =>
    (
        await api.get<PaginatedResponse<LogEntryDto>>(`/settings/logs/${encodeURIComponent(dayKey)}`, {
            params: {
                page: params.page ?? 1,
                pageSize: params.pageSize ?? 50,
                search: params.search?.trim() || undefined,
            },
            signal: params.signal,
        })
    ).data;

export const getLogDownloadUrl = (dayKey: string) =>
    api.getUri({ url: `/settings/logs/${encodeURIComponent(dayKey)}/download` });

export type LogRetentionDto = { maxDays: number };

export const getLogRetention = async () => (await api.get<LogRetentionDto>("/settings/logs/retention")).data;

export const updateLogRetention = async (maxDays: number) =>
    (await api.put<LogRetentionDto>("/settings/logs/retention", { maxDays })).data;

export type PurchaseRetentionDto = { historyDays: number };

/** Dopo quanti giorni le voci tolte da «Da acquistare» si cancellano da sole dallo storico. */
export const getPurchaseRetention = async () =>
    (await api.get<PurchaseRetentionDto>("/settings/purchases/retention")).data;

export const updatePurchaseRetention = async (historyDays: number) =>
    (await api.put<PurchaseRetentionDto>("/settings/purchases/retention", { historyDays })).data;

/** Il colore scelto per ogni significato di stato (chiavi e colori: `lib/statusColors.ts`). */
type StatusColorsDto = Record<string, string>;

/** Lo legge ogni utente loggato (colora le tabelle di tutti); lo cambia solo l'amministratore. */
export const getStatusColorSettings = async () => (await api.get<StatusColorsDto>("/settings/status-colors")).data;

export const updateStatusColorSettings = async (colors: StatusColorsDto) =>
    (await api.put<StatusColorsDto>("/settings/status-colors", colors)).data;

export const listRecentFailedLogins = async (limit?: number) =>
    (await api.get<LogEntryDto[]>("/settings/logs/failed-logins", { params: { limit } })).data;

type CompanySettingsDto = {
    name: string;
    email: string;
    address: string;
    phone: string;
    /**
     * Il fuso orario del laboratorio (nome IANA). Lo usa il server per i giorni e i mesi — filtri
     * per data, incassi mensili, date su PDF ed email, ora dei backup — non il browser, che mostra
     * gli orari nel fuso del dispositivo.
     */
    timeZone: string;
};

export type CompanySettingsInput = CompanySettingsDto;

export const getCompanySettings = async () => (await api.get<CompanySettingsDto>("/settings/company")).data;

export const updateCompanySettings = async (payload: CompanySettingsInput) =>
    (await api.put<CompanySettingsDto>("/settings/company", payload)).data;

export type EmailSettingsDto = {
    enabled: boolean;
    host: string;
    port: number;
    secure: boolean;
    username: string;
    fromName: string;
    fromEmail: string;
    alertEmail: string;
    passwordSet: boolean;
};

export type EmailSettingsInput = Pick<
    EmailSettingsDto,
    "enabled" | "host" | "port" | "secure" | "username" | "fromName" | "fromEmail" | "alertEmail"
> & { password?: string };

export const getEmailSettings = async () => (await api.get<EmailSettingsDto>("/settings/email")).data;

export const updateEmailSettings = async (payload: EmailSettingsInput) =>
    (await api.put<EmailSettingsDto>("/settings/email", payload)).data;

type EmailConnectionTestInput = {
    host: string;
    port: number;
    secure: boolean;
    username: string;
    // Assente: il server usa la password salvata, che il browser non riceve mai.
    password?: string;
    fromName: string;
    fromEmail: string;
};

export const testEmailConnection = async (payload: EmailConnectionTestInput) =>
    (await api.post<{ message: string }>("/settings/email/test", payload)).data;

/** Un avviso di prova all'indirizzo degli avvisi, con le impostazioni salvate. */
export const sendTestAlert = async () => (await api.post<{ message: string }>("/settings/email/test-alert")).data;

export type EmailLogEntryDto = {
    id: number;
    kind: "alert" | "provider" | "customer";
    recipient: string;
    subject: string;
    /** `null`: inviata. */
    error: string | null;
    link: string | null;
    sentAt: string;
    /** Falso per le email ai clienti: si reinviano dalla scheda (`link`). */
    canResend: boolean;
};

export const listEmailLog = async (params: { page: number; pageSize: number; signal?: AbortSignal }) =>
    (
        await api.get<PaginatedResponse<EmailLogEntryDto>>("/settings/email/log", {
            params: { page: params.page, pageSize: params.pageSize },
            signal: params.signal,
        })
    ).data;

export const resendLoggedEmail = async (id: number) =>
    (await api.post<{ message: string }>(`/settings/email/log/${id}/resend`)).data;

export type JobOverviewDto = {
    key: string;
    label: string;
    schedule: string;
    status: "idle" | "success" | "failed";
    lastRunAt: string | null;
    lastSuccessAt: string | null;
    nextRunAt: string | null;
    error: string | null;
};

export const listJobs = async () => (await api.get<JobOverviewDto[]>("/settings/jobs")).data;

export type SystemDiskDto = {
    key: "data" | "backups";
    label: string;
    totalBytes: number;
    // Come lo contano Proxmox e `df`, riservato a root compreso nel libero: è quello da mostrare.
    usedBytes: number;
    // Libero per chi non è root (Postgres, backend): su questo il backend calcola `low`.
    freeBytes: number;
    // Vero sotto il 10% del totale o sotto i 2 GiB liberi: lo decide il backend.
    low: boolean;
};

export type SystemStatusDto = {
    disks: SystemDiskDto[];
    databaseSizeBytes: number | null;
    /** I PDF dei contratti firmati, salvati sul disco del server (non nel database). */
    signedContracts: { count: number; totalBytes: number } | null;
    checkedAt: string;
};

export const getSystemStatus = async () => (await api.get<SystemStatusDto>("/settings/system")).data;

export type SetupStepKey = "company" | "email" | "backup";

export type SetupChecklistDto = {
    steps: Array<{ key: SetupStepKey; done: boolean }>;
    dismissed: boolean;
};

export const getSetupChecklist = async () => (await api.get<SetupChecklistDto>("/settings/setup")).data;

export const dismissSetupChecklist = async () => (await api.post<SetupChecklistDto>("/settings/setup/dismiss")).data;
