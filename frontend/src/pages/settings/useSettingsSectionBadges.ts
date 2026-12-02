import { useEffect, useState } from "react";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { getBackupSettings, getSystemStatus } from "@/lib/api/settings";
import { getUpdateInfo } from "@/lib/api/system";
import type { StatusColor } from "@/lib/statusColors";

export type SettingsSectionBadge = { label: string; color: StatusColor };

/** Le sezioni che possono avere un'etichetta di stato nel menu. */
type BadgeSectionKey = "backup" | "system" | "update";

export type SettingsSectionBadges = Partial<Record<BadgeSectionKey, SettingsSectionBadge>>;

const usedPercent = (usedBytes: number, totalBytes: number) =>
    totalBytes > 0 ? Math.round((usedBytes / totalBytes) * 100) : 0;

/**
 * Lo stato di Backup, Sistema e Aggiornamenti accanto alla loro voce nel menu delle Impostazioni:
 * prima per sapere se l'ultimo backup era fallito, se il disco era quasi pieno o se c'era una
 * versione nuova bisognava aprire ogni sezione.
 *
 * Si ricarica a ogni cambio di sezione (`refreshKey`): chi apre Backup e rifà un dump riuscito
 * deve vedere sparire "Fallito" appena torna al menu, non al prossimo caricamento della pagina.
 * Backup e disco sono dell'amministratore (agli altri il backend risponde 403); gli aggiornamenti
 * li vede chiunque. Un errore lascia la voce senza etichetta: è un'informazione in più, non deve
 * far comparire avvisi.
 */
export const useSettingsSectionBadges = (isAdmin: boolean, refreshKey: string): SettingsSectionBadges => {
    const [badges, setBadges] = useState<SettingsSectionBadges>({});
    const startRequest = useLatestRequest();

    useEffect(() => {
        const request = startRequest();

        const load = async () => {
            const [backup, system, update] = await Promise.allSettled([
                isAdmin ? getBackupSettings() : Promise.resolve(null),
                isAdmin ? getSystemStatus() : Promise.resolve(null),
                getUpdateInfo(),
            ]);

            if (!request.isCurrent()) {
                return;
            }

            const next: SettingsSectionBadges = {};

            if (backup.status === "fulfilled" && backup.value?.lastRunStatus === "failed") {
                next.backup = { label: "Fallito", color: "red" };
            }

            if (system.status === "fulfilled" && system.value) {
                const lowDisks = system.value.disks.filter((disk) => disk.low);

                if (lowDisks.length > 0) {
                    const worst = Math.max(...lowDisks.map((disk) => usedPercent(disk.usedBytes, disk.totalBytes)));
                    next.system = { label: `Disco ${worst}%`, color: "orange" };
                }
            }

            if (update.status === "fulfilled" && update.value.updateAvailable) {
                next.update = { label: update.value.remoteVersion ?? "Nuova versione", color: "blue" };
            }

            setBadges(next);
        };

        void load();
    }, [isAdmin, refreshKey, startRequest]);

    return badges;
};
