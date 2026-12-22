import { useCallback, useEffect, useState } from "react";
import { CloudUpload, HardDriveDownload, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { LoadErrorState } from "@/components/entity-card-list";
import { Button } from "@/components/ui/button";
import {
    SettingsActions,
    SettingsCard,
    SettingsErrorNote,
    SettingsLoadingBox,
    SettingsTile,
    SettingsTileGrid,
    SettingsWarningNote,
} from "@/components/settings/settingsUi";

import {
    getApiErrorMessage,
    getCustomerFilesNasStatus,
    recoverCustomerFilesFromNas,
    syncCustomerFilesToNas,
    type CustomerFilesNasStatusDto,
} from "@/lib/api";
import { formatDateTime, formatFileSize } from "@/lib/utils";

/** Con una copia o un recupero in corso si segue l'avanzamento; altrimenti basta ogni tanto. */
const activePollMs = 2000;
const idlePollMs = 30_000;

const fileCountLabel = (count: number) => (count === 1 ? "1 file" : `${count} file`);

/**
 * I file dei clienti non sono negli archivi di backup: vanno sul NAS a parte, cifrati, uno per
 * file (backend: services/customerFilesNas.ts). Qui si vede a che punto è la copia, si può farla
 * partire a mano e si rimettono sul disco i file che mancano.
 */
const BackupCustomerFilesCard = () => {
    const [status, setStatus] = useState<CustomerFilesNasStatusDto | null>(null);
    const [loadFailed, setLoadFailed] = useState(false);
    const [isStarting, setIsStarting] = useState(false);

    const load = useCallback(async () => {
        try {
            setStatus(await getCustomerFilesNasStatus());
            setLoadFailed(false);
        } catch {
            setLoadFailed(true);
        }
    }, []);

    const isActive = status?.activity != null;

    useEffect(() => {
        void (async () => {
            await load();
        })();
    }, [load]);

    useEffect(() => {
        const timer = window.setInterval(() => void load(), isActive ? activePollMs : idlePollMs);
        return () => window.clearInterval(timer);
    }, [isActive, load]);

    const start = async (action: () => Promise<CustomerFilesNasStatusDto>, failure: string) => {
        setIsStarting(true);

        try {
            setStatus(await action());
        } catch (error) {
            toast.error(getApiErrorMessage(error, failure));
            await load();
        } finally {
            setIsStarting(false);
        }
    };

    return (
        <SettingsCard
            id="search-backup-customer-files"
            title="File dei clienti sul NAS"
            description={
                <>
                    Non sono negli archivi di backup: dopo ogni backup i file nuovi si copiano, cifrati, nella cartella{" "}
                    <code>customer-files</code> del NAS. Quelli eliminati escono dal NAS dopo{" "}
                    {status?.purgeAfterDays ?? 30} giorni.
                </>
            }
            contentClassName="@container grid gap-3"
        >
            {status === null && !loadFailed ? (
                <SettingsLoadingBox label="Caricamento stato dei file dei clienti..." />
            ) : status === null ? (
                <LoadErrorState
                    message="Impossibile caricare lo stato dei file dei clienti"
                    onRetry={() => void load()}
                />
            ) : (
                <>
                    {status.nasEnabled ? null : (
                        <SettingsWarningNote title="La copia sul NAS è spenta">
                            <p>
                                {status.active === 0
                                    ? "Quando caricherai dei file nei clienti, staranno solo sul disco del server."
                                    : `${fileCountLabel(status.active)} (${formatFileSize(status.activeBytes)}) sono solo sul disco del server: se il disco si perde, si perdono anche loro.`}{" "}
                                Attiva il NAS qui sopra, in Configurazione.
                            </p>
                        </SettingsWarningNote>
                    )}

                    <SettingsTileGrid>
                        <SettingsTile
                            label="File dei clienti"
                            value={`${status.active} · ${formatFileSize(status.activeBytes)}`}
                        />
                        <SettingsTile label="Già sul NAS" value={status.copied} highlight={status.nasEnabled} />
                        <SettingsTile
                            label="Da copiare"
                            value={
                                status.pending === 0
                                    ? "Nessuno"
                                    : `${status.pending} · ${formatFileSize(status.pendingBytes)}`
                            }
                        />
                        <SettingsTile
                            label="Ultima copia"
                            value={status.lastSync ? formatDateTime(status.lastSync.at) : "Non ancora, da questo avvio"}
                            status={status.lastSync ? status.lastSync.status : undefined}
                        />
                    </SettingsTileGrid>

                    {status.activity ? (
                        <p role="status" className="flex items-center gap-2 text-sm">
                            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                            {status.activity.kind === "sync" ? "Copia sul NAS in corso" : "Recupero dal NAS in corso"}
                            {status.activity.total !== null && status.activity.total > 0
                                ? `: ${status.activity.done} di ${status.activity.total}`
                                : "..."}
                        </p>
                    ) : null}

                    {status.lastSync?.status === "failed" && status.lastSync.error ? (
                        <SettingsErrorNote label="Ultima copia non riuscita" message={status.lastSync.error} />
                    ) : null}

                    {status.missingOnDisk > 0 ? (
                        <SettingsWarningNote
                            title={`${fileCountLabel(status.missingOnDisk)} ${status.missingOnDisk === 1 ? "manca" : "mancano"} sul disco del server`}
                        >
                            <p>
                                Succede dopo il ripristino su un server nuovo o se il disco si è perso: nella scheda del
                                cliente appaiono come non disponibili.{" "}
                                {status.nasEnabled
                                    ? "«Recupera dal NAS» li riprende dalla copia cifrata."
                                    : "Con il NAS attivo si possono recuperare dalla copia cifrata."}
                            </p>
                        </SettingsWarningNote>
                    ) : null}

                    {status.lastRecover ? (
                        status.lastRecover.status === "failed" ? (
                            <SettingsErrorNote
                                label="Recupero non riuscito"
                                message={status.lastRecover.error ?? "Errore sconosciuto"}
                            />
                        ) : (
                            <p className="text-sm text-muted-foreground">
                                Ultimo recupero, {formatDateTime(status.lastRecover.at)}:{" "}
                                {fileCountLabel(status.lastRecover.recovered)}{" "}
                                {status.lastRecover.recovered === 1 ? "rimesso" : "rimessi"} sul disco
                                {status.lastRecover.notOnNas > 0
                                    ? `, ${fileCountLabel(status.lastRecover.notOnNas)} non ${status.lastRecover.notOnNas === 1 ? "trovato" : "trovati"} sul NAS`
                                    : ""}
                                .
                            </p>
                        )
                    ) : null}

                    <SettingsActions>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={!status.nasEnabled || isActive || isStarting || status.missingOnDisk === 0}
                            onClick={() =>
                                void start(recoverCustomerFilesFromNas, "Impossibile avviare il recupero dal NAS")
                            }
                        >
                            <HardDriveDownload className="size-4" />
                            Recupera dal NAS
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            disabled={!status.nasEnabled || isActive || isStarting}
                            onClick={() => void start(syncCustomerFilesToNas, "Impossibile avviare la copia sul NAS")}
                        >
                            <CloudUpload className="size-4" />
                            Copia ora
                        </Button>
                    </SettingsActions>
                </>
            )}
        </SettingsCard>
    );
};

export default BackupCustomerFilesCard;
