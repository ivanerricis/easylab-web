import { loadState as loadBackupState } from "./backupState";
import { getLastCustomerFilesSync } from "./customerFilesNas";
import { getJobRun, hourlyJobLabels, type HourlyJobKey } from "./jobStatus";
import { getUpdateSchedule } from "./updateSchedule";

type JobOverview = {
    key: string;
    label: string;
    /** Ogni quanto gira, in parole. */
    schedule: string;
    status: "idle" | "success" | "failed";
    lastRunAt: string | null;
    /** Solo per i controlli a ore: quando è riuscito l'ultima volta, se l'ultimo giro è fallito. */
    lastSuccessAt: string | null;
    nextRunAt: string | null;
    error: string | null;
};

const hourlyJob = (key: HourlyJobKey): JobOverview => {
    const run = getJobRun(key);

    return {
        key,
        label: hourlyJobLabels[key],
        schedule: "Ogni ora",
        status: run.lastRunAt === null ? "idle" : run.lastError === null ? "success" : "failed",
        lastRunAt: run.lastRunAt,
        lastSuccessAt: run.lastSuccessAt,
        nextRunAt: null,
        error: run.lastError,
    };
};

/** Tutti gli automatismi del server in un elenco solo, per Impostazioni → Sistema. */
export const getJobsOverview = async (): Promise<JobOverview[]> => {
    const [backup, update] = await Promise.all([loadBackupState(), getUpdateSchedule()]);
    const filesSync = getLastCustomerFilesSync();

    return [
        {
            key: "backup",
            label: "Backup",
            schedule: backup.autoEnabled ? "Automatico" : "Solo a mano",
            status: backup.lastRunStatus,
            lastRunAt: backup.lastRunAt,
            lastSuccessAt: null,
            nextRunAt: backup.autoEnabled ? backup.nextRunAt : null,
            error: backup.lastRunStatus === "failed" ? backup.lastError : null,
        },
        {
            key: "backup-nas",
            label: "Copia dei backup sul NAS",
            schedule: backup.smbEnabled ? "Dopo ogni backup" : "Non attiva",
            status: backup.smbLastStatus,
            lastRunAt: backup.smbLastRunAt,
            lastSuccessAt: null,
            nextRunAt: null,
            error: backup.smbLastStatus === "failed" ? backup.smbLastError : null,
        },
        {
            key: "backup-test",
            label: "Prova dei backup",
            schedule: "Una volta al mese",
            status: !backup.restoreTest || backup.restoreTest.status === "running" ? "idle" : backup.restoreTest.status,
            lastRunAt: backup.restoreTest?.at ?? null,
            lastSuccessAt: null,
            nextRunAt: backup.nextRestoreTestAt,
            error: backup.restoreTest?.error ?? null,
        },
        {
            key: "customer-files-nas",
            label: "Copia dei file dei clienti sul NAS",
            schedule: backup.smbEnabled ? "Dopo ogni backup" : "Non attiva",
            status: filesSync?.status ?? "idle",
            lastRunAt: filesSync?.at ?? null,
            lastSuccessAt: null,
            nextRunAt: null,
            error: filesSync?.error ?? null,
        },
        {
            key: "update",
            label: "Aggiornamento programmato",
            schedule: update.scheduledAt ? "Programmato" : "Nessuno in programma",
            status: update.lastOutcome === "success" || update.lastOutcome === "failed" ? update.lastOutcome : "idle",
            lastRunAt: update.lastOutcome === "cancelled" ? null : update.lastOutcomeAt,
            lastSuccessAt: null,
            nextRunAt: update.scheduledAt,
            error: update.lastOutcome === "failed" ? update.lastOutcomeMessage : null,
        },
        ...(Object.keys(hourlyJobLabels) as HourlyJobKey[]).map(hourlyJob),
    ];
};
