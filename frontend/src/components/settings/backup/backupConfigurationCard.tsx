import { LoadErrorState } from "@/components/entity-card-list";
import { SettingsCard, SettingsLoadingBox } from "@/components/settings/settingsUi";
import BackupKeyRow from "./backupKeyRow";
import BackupScheduleFields from "./backupScheduleFields";
import BackupSmbFields from "./backupSmbFields";
import type { BackupPanel } from "./useBackupPanel";

const BackupConfigurationCard = ({ panel }: { panel: BackupPanel }) => (
    <SettingsCard
        title="Configurazione"
        description="Pianificazione del dump automatico, copia su un NAS e chiave di cifratura."
        contentClassName="@container"
    >
        {panel.isLoading ? (
            <SettingsLoadingBox />
        ) : panel.loadFailed ? (
            // Senza, il modulo restava modificabile con i valori di partenza, e "Salva" li
            // scriveva sopra la configurazione vera.
            <LoadErrorState
                message="Impossibile caricare le impostazioni backup"
                onRetry={() => void panel.reloadSettings()}
            />
        ) : (
            <>
                {/* Affiancati in base alla larghezza della card, non dello schermo, e solo da
                    1024px in su, come i gruppi di Email: ognuno divide a sua volta i campi in due
                    colonne, e con `xl` a 1440px (barra laterale e menu delle impostazioni aperti)
                    i campi del NAS restavano larghi poco più di 160px. */}
                <div className="grid gap-3 @5xl:grid-cols-2">
                    <BackupScheduleFields panel={panel} />
                    <BackupSmbFields panel={panel} />
                </div>

                <BackupKeyRow panel={panel} />
            </>
        )}
    </SettingsCard>
);

export default BackupConfigurationCard;
