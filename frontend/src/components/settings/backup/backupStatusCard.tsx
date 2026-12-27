import { useState, type ReactNode } from "react";
import { AlertTriangle, CheckCircle2, CircleDashed, Loader2, Play } from "lucide-react";
import { LoadErrorState } from "@/components/entity-card-list";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
    SettingsCard,
    SettingsErrorNote,
    SettingsLoadingBox,
    SettingsStatusHero,
    type SettingsTone,
} from "@/components/settings/settingsUi";
import { cn, formatDateTime, formatFileSize } from "@/lib/utils";
import { buildBackupDays, type BackupDay, type BackupDayOutcome } from "./backupHistory";
import type { BackupPanel } from "./useBackupPanel";

const outcomeClasses: Record<BackupDayOutcome, string> = {
    success: "bg-status-green",
    "nas-failed": "bg-status-yellow",
    failed: "bg-status-red",
    none: "border border-border bg-muted",
};

const outcomeLabels: Record<BackupDayOutcome, string> = {
    success: "Riuscito",
    "nas-failed": "Riuscito, copia NAS fallita",
    failed: "Fallito",
    none: "Nessun backup",
};

const dayFormat = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
const timeFormat = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });

/** Il riquadro in alto: com'è andato l'ultimo backup, detto in una frase. */
const useHeadline = (panel: BackupPanel): { tone: SettingsTone; icon: ReactNode; title: string } => {
    if (panel.isRunningBackup) {
        return { tone: "neutral", icon: <Loader2 className="size-5 animate-spin" />, title: "Backup in corso..." };
    }
    if (panel.lastRunStatus === "failed") {
        return {
            tone: "danger",
            icon: <AlertTriangle className="size-5" />,
            title: "L'ultimo backup non è riuscito",
        };
    }
    if (panel.lastRunStatus === "success") {
        // La copia sul NAS è di questo stesso backup solo se ha la sua stessa ora.
        const nasFailed = panel.smbLastStatus === "failed" && panel.smbLastRunAt === panel.lastRunAt;
        return nasFailed
            ? {
                  tone: "warning",
                  icon: <AlertTriangle className="size-5" />,
                  title: "Backup riuscito, ma la copia sul NAS no",
              }
            : { tone: "success", icon: <CheckCircle2 className="size-5" />, title: "L'ultimo backup è riuscito" };
    }
    return { tone: "neutral", icon: <CircleDashed className="size-5" />, title: "Nessun backup eseguito finora" };
};

const DayCell = ({ day }: { day: BackupDay }) => {
    const label = `${dayFormat.format(day.date)}: ${outcomeLabels[day.outcome].toLowerCase()}`;

    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <span
                    role="img"
                    aria-label={label}
                    className={cn("h-7 min-w-0 rounded-sm", outcomeClasses[day.outcome])}
                />
            </TooltipTrigger>
            <TooltipContent>
                <p className="font-medium">{dayFormat.format(day.date)}</p>
                {day.runs.length === 0 ? (
                    <p>Nessun backup</p>
                ) : (
                    day.runs.map((run) => (
                        <p key={run.at}>
                            {timeFormat.format(new Date(run.at))} · {run.origin === "auto" ? "automatico" : "manuale"} ·{" "}
                            {run.status === "failed"
                                ? "fallito"
                                : run.nas === "failed"
                                  ? "riuscito, copia NAS fallita"
                                  : "riuscito"}
                        </p>
                    ))
                )}
            </TooltipContent>
        </Tooltip>
    );
};

/**
 * Gli ultimi 30 giorni, un quadratino per giorno colorato con l'esito peggiore: un buco nei
 * backup automatici o un fallimento di qualche notte fa si vedono a colpo d'occhio, mentre
 * prima la pagina diceva solo com'era andato l'ultimo.
 */
const BackupDaysStrip = ({ panel }: { panel: BackupPanel }) => {
    const days = buildBackupDays(panel.runHistory);

    return (
        <div className="grid gap-1.5">
            <p className="text-xs text-muted-foreground">Ultimi 30 giorni</p>
            <div className="grid grid-cols-[repeat(30,minmax(0,1fr))] gap-0.5 sm:gap-1">
                {days.map((day) => (
                    <DayCell key={day.date.toISOString()} day={day} />
                ))}
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
                <span>{dayFormat.format(days[0].date)}</span>
                <span>oggi</span>
            </div>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {(["success", "nas-failed", "failed", "none"] as const).map((outcome) => (
                    <span key={outcome} className="inline-flex items-center gap-1.5">
                        <span aria-hidden="true" className={cn("size-2.5 rounded-xs", outcomeClasses[outcome])} />
                        {outcomeLabels[outcome]}
                    </span>
                ))}
            </div>
        </div>
    );
};

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="grid min-w-0 gap-0.5">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-sm font-medium break-words">{children}</span>
    </div>
);

/**
 * Lo stato prima di tutto, in una frase con il suo colore, poi la striscia dei 30 giorni e quattro
 * fatti. Prima erano quattro tessere uguali con un badge ciascuna: per capire se c'era un
 * problema si dovevano leggere tutte. Percorso dell'ultimo archivio ed errori completi stanno
 * sotto "Dettagli": servono solo quando qualcosa non va.
 */
const BackupStatusCard = ({ panel }: { panel: BackupPanel }) => {
    const [showDetails, setShowDetails] = useState(false);
    const headline = useHeadline(panel);
    const hasDetails = Boolean(panel.lastDumpPath || panel.lastError || panel.smbLastError);

    return (
        <SettingsCard
            id="search-backup-status"
            title="Stato backup"
            action={
                <Button
                    type="button"
                    // Con la lettura fallita il modulo ha i valori di partenza, non la configurazione vera
                    // (NAS compreso): il backup partirebbe con i passi sbagliati nella finestra di avanzamento.
                    disabled={panel.isRunningBackup || panel.isSaving || panel.isLoading || panel.loadFailed}
                    onClick={() => void panel.handleRunBackup()}
                >
                    <Play className="size-4" />
                    {panel.isRunningBackup ? "Backup in corso..." : "Esegui backup adesso"}
                </Button>
            }
        >
            {panel.isLoading ? (
                <SettingsLoadingBox />
            ) : panel.loadFailed ? (
                // Senza, dopo una lettura fallita la card mostrava "Nessun backup eseguito finora" e
                // "Mai eseguito" (i valori di partenza), che sembrano dati veri e non lo sono.
                <LoadErrorState
                    message="Impossibile caricare lo stato del backup"
                    onRetry={() => void panel.reloadSettings()}
                />
            ) : (
                <>
                    <SettingsStatusHero tone={headline.tone} icon={headline.icon} title={headline.title}>
                        {panel.lastRunAt ? formatDateTime(panel.lastRunAt) : "Mai eseguito"}
                        {hasDetails ? (
                            <>
                                {" · "}
                                <button
                                    type="button"
                                    className="cursor-pointer text-primary-text underline-offset-2 hover:underline"
                                    aria-expanded={showDetails}
                                    onClick={() => setShowDetails((open) => !open)}
                                >
                                    {showDetails ? "Nascondi dettagli" : "Dettagli"}
                                </button>
                            </>
                        ) : null}
                        {/* L'errore intero sta nei dettagli: qui una riga sola. */}
                        {panel.lastRunStatus === "failed" && panel.lastError && !showDetails ? (
                            <span className="line-clamp-1">{panel.lastError}</span>
                        ) : null}
                    </SettingsStatusHero>

                    {showDetails ? (
                        <div className="grid gap-2">
                            {panel.lastDumpPath ? (
                                <p className="text-xs text-muted-foreground">
                                    Ultimo archivio:{" "}
                                    <span className="font-mono break-all text-foreground">{panel.lastDumpPath}</span>
                                </p>
                            ) : null}
                            {panel.lastError ? (
                                <SettingsErrorNote label="Ultimo errore backup" message={panel.lastError} />
                            ) : null}
                            {panel.smbLastError ? (
                                <SettingsErrorNote label="Ultimo errore NAS" message={panel.smbLastError} />
                            ) : null}
                        </div>
                    ) : null}

                    <BackupDaysStrip panel={panel} />

                    {panel.restoreTest?.status === "failed" ? (
                        <SettingsErrorNote
                            label="Ultima prova non riuscita"
                            message={`${panel.restoreTest.fileName}: ${panel.restoreTest.error ?? "causa non indicata"}`}
                        />
                    ) : null}

                    <div className="grid gap-3 border-t pt-3 @sm:grid-cols-2 @2xl:grid-cols-4">
                        <Fact label="Prossimo automatico">
                            {panel.nextRunAt ? formatDateTime(panel.nextRunAt) : "Spento"}
                        </Fact>
                        <Fact label="Copia sul NAS">
                            {panel.smbLastRunAt ? (
                                <>
                                    {formatDateTime(panel.smbLastRunAt)}
                                    {panel.smbLastStatus === "failed" ? (
                                        <span className="text-destructive-text"> · fallita</span>
                                    ) : null}
                                </>
                            ) : (
                                "Mai eseguita"
                            )}
                        </Fact>
                        <Fact label="Ultima prova">
                            {panel.restoreTest ? (
                                <>
                                    {formatDateTime(panel.restoreTest.at)}
                                    {panel.restoreTest.status === "success" ? (
                                        " · riuscita"
                                    ) : panel.restoreTest.status === "running" ? (
                                        " · in corso"
                                    ) : (
                                        <span className="text-destructive-text"> · fallita</span>
                                    )}
                                </>
                            ) : (
                                "Mai eseguita"
                            )}
                        </Fact>
                        <Fact label="Backup sul server">
                            {panel.dumpFiles.length === 0
                                ? "Nessuno"
                                : `${panel.dumpFiles.length} · ${formatFileSize(panel.totalDumpsSize)}`}
                        </Fact>
                    </div>
                </>
            )}
        </SettingsCard>
    );
};

export default BackupStatusCard;
