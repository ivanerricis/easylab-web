import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import CopyableValue from "@/components/dialogs/settings/copyableValue";
import type { BackupPanel } from "./useBackupPanel";

/**
 * L'archivio di backup (locale o sul NAS) è cifrato con questa chiave, generata da sola e
 * mai inclusa nell'archivio stesso. Va mostrata solo su richiesta, non caricata insieme al
 * resto del pannello: è l'unico dato qui che permette di leggere il contenuto di un backup,
 * quindi meglio non tenerla in memoria finché non serve davvero copiarla.
 *
 * Una riga in fondo a Configurazione e non più una card sua: era una card intera per un
 * pulsante solo. Sta sotto "Salva" perché non è un campo del modulo e non si salva.
 */
const BackupKeyRow = ({ panel }: { panel: BackupPanel }) => (
    <div id="search-backup-key" className="grid scroll-mt-4 gap-3 border-t pt-3">
        <div className="grid gap-3 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-6">
            <div className="grid gap-0.5">
                <span className="text-sm font-semibold">Chiave di cifratura</span>
                <span className="text-xs text-muted-foreground">
                    Ogni backup è cifrato con questa chiave: un archivio rubato dal NAS resta illeggibile. Conservala
                    altrove (es. un password manager): se il server viene perso insieme al suo disco, è l&apos;unico
                    modo per ripristinare un backup su un server nuovo.
                </span>
            </div>
            {panel.backupKey ? null : (
                <Button type="button" variant="outline" onClick={panel.openBackupKeyDialog}>
                    <KeyRound className="size-4" />
                    Mostra ed esporta la chiave
                </Button>
            )}
        </div>
        {panel.backupKey ? (
            <CopyableValue
                id="backupKey"
                label="Chiave di backup"
                value={panel.backupKey}
                copiedMessage="Chiave di backup copiata"
                errorMessage="Impossibile copiare la chiave: selezionala e copiala a mano"
            />
        ) : null}
    </div>
);

export default BackupKeyRow;
