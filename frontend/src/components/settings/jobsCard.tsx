import { startTransition, useCallback, useEffect, useState } from "react";
import { LoadErrorState } from "@/components/entity-card-list";
import RefreshButton from "@/components/refresh-button";
import { SettingsCard, SettingsLoadingBox, SettingsStatusBadge } from "@/components/settings/settingsUi";
import { listJobs, type JobOverviewDto } from "@/lib/api";
import { formatDateTime } from "@/lib/utils";

/** "Ogni ora · ultimo: 24/12/2026 10:00 · prossimo: …", solo con le parti che ci sono. */
const jobTimes = (job: JobOverviewDto) =>
    [
        job.schedule,
        job.lastRunAt ? `ultimo: ${formatDateTime(job.lastRunAt)}` : null,
        job.nextRunAt ? `prossimo: ${formatDateTime(job.nextRunAt)}` : null,
        job.status === "failed" && job.lastSuccessAt ? `ultimo riuscito: ${formatDateTime(job.lastSuccessAt)}` : null,
    ]
        .filter(Boolean)
        .join(" · ");

/** Quello che il server fa da solo, e com'è andato l'ultimo giro: prima si leggeva solo nei log. */
const JobsCard = () => {
    const [jobs, setJobs] = useState<JobOverviewDto[] | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);

    const load = useCallback(async () => {
        try {
            setJobs(await listJobs());
            setLoadFailed(false);
        } catch {
            setLoadFailed(true);
        }
    }, []);

    useEffect(() => {
        startTransition(() => {
            void load();
        });
    }, [load]);

    return (
        <SettingsCard
            id="search-jobs"
            title="Automatismi"
            description="Quello che il server fa da solo, e com'è andata l'ultima volta."
            action={<RefreshButton size="icon" onRefresh={load} label="Aggiorna automatismi" />}
        >
            {loadFailed ? (
                <LoadErrorState message="Impossibile caricare gli automatismi" onRetry={() => void load()} />
            ) : jobs === null ? (
                <SettingsLoadingBox label="Caricamento automatismi..." />
            ) : (
                <ul className="divide-y rounded-md border">
                    {jobs.map((job) => (
                        <li key={job.key} className="flex items-start justify-between gap-3 px-3 py-2.5">
                            <div className="grid min-w-0 gap-0.5">
                                <span className="text-sm font-medium">{job.label}</span>
                                <span className="text-xs text-muted-foreground">{jobTimes(job)}</span>
                                {job.error ? (
                                    <span className="text-xs wrap-anywhere text-destructive-text">{job.error}</span>
                                ) : null}
                            </div>
                            <SettingsStatusBadge status={job.status} />
                        </li>
                    ))}
                </ul>
            )}
        </SettingsCard>
    );
};

export default JobsCard;
