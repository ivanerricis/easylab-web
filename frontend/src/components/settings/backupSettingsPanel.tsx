import { SettingsSection, SettingsUnsavedBar } from "@/components/settings/settingsUi";
import BackupConfigurationCard from "./backup/backupConfigurationCard";
import BackupCustomerFilesCard from "./backup/backupCustomerFilesCard";
import BackupKeyDialog from "./backup/backupKeyDialog";
import BackupRestoreCard from "./backup/backupRestoreCard";
import BackupRestoreDialog from "./backup/backupRestoreDialog";
import BackupStatusCard from "./backup/backupStatusCard";
import { useBackupPanel } from "./backup/useBackupPanel";

type Props = {
    /** Chiamata a ogni cambio di "ci sono modifiche non salvate", e con `false` allo smontaggio. */
    onDirtyChange?: (isDirty: boolean) => void;
};

/**
 * Composizione delle schede del pannello backup. Stato e azioni vivono in
 * `useBackupPanel`; ogni scheda riceve l'oggetto restituito dall'hook come unica prop,
 * perché condividono lo stesso stato e enumerarne i campi uno per uno nelle firme non
 * aggiungerebbe informazione.
 */
const BackupSettingsPanel = ({ onDirtyChange }: Props) => {
    // La segnalazione delle modifiche non salvate alla pagina la fa `useSettingsForm`, dentro l'hook.
    const panel = useBackupPanel({ onDirtyChange });

    return (
        <SettingsSection>
            <BackupStatusCard panel={panel} />
            <BackupConfigurationCard panel={panel} />
            <BackupCustomerFilesCard />
            <BackupRestoreCard panel={panel} />
            <BackupRestoreDialog panel={panel} />
            <BackupKeyDialog panel={panel} />
            <SettingsUnsavedBar
                isDirty={panel.isDirty}
                isSaving={panel.isSaving}
                disabled={panel.isRunningBackup}
                onSave={() => void panel.handleSave()}
                onDiscard={panel.discardChanges}
            />
        </SettingsSection>
    );
};

export default BackupSettingsPanel;
