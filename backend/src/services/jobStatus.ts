import { rootErrorMessage } from "../middleware/describeError";

/**
 * L'ultimo giro dei controlli automatici che non hanno uno stato salvato su file: quando sono
 * girati, se è andata bene e l'ultimo errore. In memoria: girano tutti all'avvio (il disco dopo un
 * minuto), quindi dopo un riavvio si riempie da sé.
 */
export const hourlyJobLabels = {
    "rental-billing": "Avvisi di fatturazione dei noleggi",
    "contract-invoices": "Promemoria di fatturazione dei contratti",
    "disk-space": "Controllo dello spazio su disco",
    sessions: "Pulizia delle sessioni scadute",
    purchases: "Pulizia dello storico «Da acquistare»",
    logs: "Pulizia dei log vecchi",
} as const;

export type HourlyJobKey = keyof typeof hourlyJobLabels;

export type JobRun = { lastRunAt: string | null; lastSuccessAt: string | null; lastError: string | null };

const neverRun: JobRun = { lastRunAt: null, lastSuccessAt: null, lastError: null };
const runs = new Map<HourlyJobKey, JobRun>();

/** Da chiamare alla fine di ogni giro: senza `error` è riuscito. */
export const recordJobRun = (key: HourlyJobKey, error?: unknown) => {
    const now = new Date().toISOString();

    runs.set(
        key,
        error === undefined
            ? { lastRunAt: now, lastSuccessAt: now, lastError: null }
            : {
                  lastRunAt: now,
                  lastSuccessAt: getJobRun(key).lastSuccessAt,
                  lastError: rootErrorMessage(error),
              }
    );
};

export const getJobRun = (key: HourlyJobKey): JobRun => runs.get(key) ?? neverRun;

export const resetJobRuns = () => {
    runs.clear();
};
