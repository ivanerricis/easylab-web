import { useEffect, useState } from "react";
import { ChevronDown, RotateCcw } from "lucide-react";
import { LoadErrorState } from "@/components/entity-card-list";
import { Button } from "@/components/ui/button";
import RefreshButton from "@/components/refresh-button";
import SettingsFileInput from "@/components/settings/settingsFileInput";
import {
    SettingsCard,
    SettingsErrorNote,
    SettingsGroup,
    SettingsLoadingBox,
    SettingsStatusBadge,
    SettingsWarningNote,
} from "@/components/settings/settingsUi";
import DetailItem, { DetailGrid } from "@/components/detail-item";
import { cn, formatDateTime, formatFileSize } from "@/lib/utils";
import { settingsRevealEvent } from "@/pages/settings/settingsSearch";
import BackupDumpsList from "./backupDumpsList";
import type { BackupPanel } from "./useBackupPanel";

/** Un titoletto dentro la card, come i gruppi di righe della sezione Tema. */
const RestoreGroupTitle = ({ children }: { children: string }) => (
    <p className="text-xs font-bold tracking-wider text-foreground/60 uppercase">{children}</p>
);

/**
 * I due modi di ripristinare in una card sola: prima erano "Archivio dump" e "Ripristino da file
 * esterno", due card con la stessa avvertenza ripetuta, e l'esito dell'ultimo ripristino stava solo
 * nella seconda anche quando si era ripristinato un dump dell'archivio.
 */
const BackupRestoreCard = ({ panel }: { panel: BackupPanel }) => {
    // Chiuso di serie: si ripristina di rado, e aperto metteva un elenco di dump e un pulsante
    // rosso sotto gli occhi a ogni visita della sezione. Resta aperto durante un ripristino.
    const [isOpen, setIsOpen] = useState(false);
    const open = isOpen || panel.isRestoring;

    // Arrivando qui dalla ricerca delle impostazioni la card si apre da sola.
    useEffect(() => {
        const card = document.getElementById("search-backup-restore");
        const reveal = () => setIsOpen(true);
        card?.addEventListener(settingsRevealEvent, reveal);
        return () => card?.removeEventListener(settingsRevealEvent, reveal);
    }, []);

    return (
        <SettingsCard
            id="search-backup-restore"
            title="Ripristino"
            keepDescriptionOnMobile
            description="Sovrascrive i dati attuali ed è irreversibile: valuta di eseguire prima un dump del database corrente."
            destructive
            action={
                <>
                    {open ? (
                        <RefreshButton
                            size="icon"
                            onRefresh={panel.loadDumpFiles}
                            isRefreshing={panel.isLoadingDumps}
                            label="Aggiorna elenco dump"
                        />
                    ) : null}
                    <Button
                        type="button"
                        variant="outline"
                        aria-expanded={open}
                        aria-controls="backup-restore-content"
                        disabled={panel.isRestoring}
                        onClick={() => setIsOpen((current) => !current)}
                    >
                        {open ? "Chiudi" : "Apri"}
                        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} />
                    </Button>
                </>
            }
            // Chiusa resta solo l'intestazione: senza `pb-0` sotto c'era la striscia vuota del padding.
            className={open ? undefined : "pb-0"}
            contentClassName={open ? undefined : "hidden"}
        >
            <div id="backup-restore-content" className="contents">
                {open ? (
                    <>
                        <RestoreGroupTitle>Dump sul server</RestoreGroupTitle>
                        <BackupDumpsList panel={panel} />

                        <RestoreGroupTitle>Da un file esterno</RestoreGroupTitle>
                        {panel.isLoading ? (
                            <SettingsLoadingBox destructive />
                        ) : panel.loadFailed ? (
                            // Senza, "Ultimo ripristino" mostrava "-" e "Mai eseguito" (valori di
                            // partenza) come se non ci fosse mai stato un ripristino.
                            <LoadErrorState
                                message="Impossibile caricare lo stato del ripristino"
                                onRetry={() => void panel.reloadSettings()}
                            />
                        ) : (
                            <>
                                <SettingsGroup destructive>
                                    <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                                        <SettingsFileInput
                                            id="restoreUpload"
                                            label="File .tar.gz o .sql"
                                            accept=".sql,.gz,.tar.gz,text/plain,application/sql,application/gzip"
                                            disabled={panel.isRestoring}
                                            onChange={panel.handleRestoreFileSelected}
                                            status={
                                                panel.restoreUploadFile
                                                    ? `${panel.restoreUploadFile.name} (${formatFileSize(panel.restoreUploadFile.size)})`
                                                    : undefined
                                            }
                                        />
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            disabled={!panel.restoreUploadFile || panel.isRestoring}
                                            onClick={() =>
                                                panel.restoreUploadFile &&
                                                panel.openRestoreConfirm({
                                                    type: "upload",
                                                    file: panel.restoreUploadFile,
                                                })
                                            }
                                        >
                                            <RotateCcw className="size-4" />
                                            Ripristina da questo file
                                        </Button>
                                    </div>
                                </SettingsGroup>

                                {panel.secretsToReconfigure.length > 0 ? (
                                    <SettingsWarningNote title="Password da reinserire dopo il ripristino">
                                        <p className="text-muted-foreground">
                                            Le password sono cifrate con una chiave che resta sul server e non viene
                                            inclusa nei backup. Ripristinando su un&apos;altra macchina non sono più
                                            leggibili e vanno riscritte:
                                        </p>
                                        <ul className="list-disc pl-5">
                                            {panel.secretsToReconfigure.map((secret) => (
                                                <li key={secret}>{secret}</li>
                                            ))}
                                        </ul>
                                    </SettingsWarningNote>
                                ) : null}

                                <SettingsGroup destructive>
                                    <DetailGrid layout="rows">
                                        <DetailItem
                                            label="Ultimo ripristino"
                                            value={
                                                <span className="inline-flex flex-wrap items-center justify-end gap-2">
                                                    {formatDateTime(panel.lastRestoreAt)}
                                                    <SettingsStatusBadge status={panel.lastRestoreStatus} />
                                                </span>
                                            }
                                        />
                                        <DetailItem
                                            label="Dump utilizzato"
                                            value={
                                                <span className="font-mono">{panel.lastRestoreFileName ?? "-"}</span>
                                            }
                                        />
                                    </DetailGrid>
                                    {panel.lastRestoreError ? (
                                        <SettingsErrorNote label="Ultimo errore" message={panel.lastRestoreError} />
                                    ) : null}
                                </SettingsGroup>
                            </>
                        )}
                    </>
                ) : null}
            </div>
        </SettingsCard>
    );
};

export default BackupRestoreCard;
