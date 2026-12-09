import type { BackupRunRecordDto } from "@/lib/api/settings";

/** L'esito di un giorno nella striscia: il peggiore fra i backup di quel giorno. */
export type BackupDayOutcome = "failed" | "nas-failed" | "success" | "none";

export type BackupDay = {
    date: Date;
    outcome: BackupDayOutcome;
    runs: BackupRunRecordDto[];
};

const severity: Record<BackupDayOutcome, number> = { none: 0, success: 1, "nas-failed": 2, failed: 3 };

const outcomeOf = (run: BackupRunRecordDto): BackupDayOutcome =>
    run.status === "failed" ? "failed" : run.nas === "failed" ? "nas-failed" : "success";

// Il giorno nel fuso del browser, come le date e gli orari mostrati nel resto della pagina:
// un backup delle 00:30 è di quel giorno anche se in UTC era ancora il giorno prima.
const dayKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

/**
 * Gli ultimi `days` giorni, oggi compreso, dal più vecchio: per ognuno le esecuzioni di quel
 * giorno e l'esito peggiore. Un giorno con un backup fallito e uno riuscito resta rosso: il
 * fallimento è quello che va visto.
 */
export const buildBackupDays = (runs: BackupRunRecordDto[], today = new Date(), days = 30): BackupDay[] => {
    const byDay = new Map<string, BackupRunRecordDto[]>();
    for (const run of runs) {
        const at = new Date(run.at);
        if (Number.isNaN(at.getTime())) {
            continue;
        }
        const key = dayKey(at);
        byDay.set(key, [...(byDay.get(key) ?? []), run]);
    }

    return Array.from({ length: days }, (_, index) => {
        const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (days - 1 - index));
        const dayRuns = byDay.get(dayKey(date)) ?? [];
        const outcome = dayRuns
            .map(outcomeOf)
            .reduce<BackupDayOutcome>((worst, next) => (severity[next] > severity[worst] ? next : worst), "none");
        return { date, outcome, runs: dayRuns };
    });
};
