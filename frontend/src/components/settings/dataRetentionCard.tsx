import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SettingsCard } from "@/components/settings/settingsUi";
import { useSettingsForm } from "@/hooks/useSettingsForm";
import { getLogRetention, getPurchaseRetention, updateLogRetention, updatePurchaseRetention } from "@/lib/api";

type DaysForm = { days: number | null };
const emptyForm: DaysForm = { days: null };

/**
 * Una riga "quanti giorni si tiene": campo e "Salva" suoi, perché ogni valore ha il suo endpoint e
 * il suo intervallo. `null` finché il valore non è arrivato (o se il caricamento è fallito): il
 * campo resta vuoto e "Salva" spento.
 */
const RetentionDaysRow = ({
    id,
    label,
    min,
    max,
    load,
    save,
    messages,
}: {
    id: string;
    label: string;
    min: number;
    max: number;
    load: () => Promise<number>;
    save: (days: number) => Promise<number>;
    messages: { loadError: string; saveError: string; saved: string };
}) => {
    const {
        formValues: { days },
        setFormValues,
        isLoading,
        isSaving,
        handleSave,
    } = useSettingsForm<number, DaysForm>({
        load,
        // Mai null qui: "Salva" è spento finché il valore non è un intero nell'intervallo.
        save: (values) => save(values.days ?? min),
        toForm: (value) => ({ days: value }),
        defaultValues: emptyForm,
        messages,
    });
    const isValid = days !== null && Number.isInteger(days) && days >= min && days <= max;

    return (
        <div className="flex flex-wrap items-center gap-1.5">
            <Label htmlFor={id} className="min-w-56 text-sm">
                {label}
            </Label>
            <Input
                id={id}
                type="number"
                min={min}
                max={max}
                className="w-20 text-center"
                disabled={isLoading}
                value={days ?? ""}
                onChange={(event) => setFormValues({ days: Number(event.target.value) })}
            />
            <span className="text-sm text-muted-foreground">giorni</span>
            <Button
                type="button"
                variant="outline"
                aria-label={`Salva: ${label}`}
                disabled={isLoading || isSaving || !isValid}
                onClick={() => void handleSave()}
            >
                <Save className="size-4" />
                {isSaving ? "Salvataggio..." : "Salva"}
            </Button>
        </div>
    );
};

/**
 * Per quanto si tengono i dati che si cancellano da soli, in un posto solo: prima la durata dei log
 * stava nell'intestazione dei Log e quella dello storico «Da acquistare» qui in Sistema, e chi ne
 * cercava una non sapeva dell'altra. I backup restano nella loro sezione: il numero da tenere fa
 * parte della pianificazione, che si salva tutta insieme. Solo l'amministratore, come Sistema.
 */
const DataRetentionCard = () => (
    <SettingsCard
        id="search-data-retention"
        title="Conservazione dati"
        description="Dopo quanti giorni si cancellano da soli i dati che non servono più. Il numero di backup da tenere si sceglie in Backup."
    >
        <div className="grid gap-3">
            <RetentionDaysRow
                id="purchase-history-days"
                label="Storico «Da acquistare»"
                min={1}
                max={365}
                load={async () => (await getPurchaseRetention()).historyDays}
                save={async (days) => (await updatePurchaseRetention(days)).historyDays}
                messages={{
                    loadError: "Impossibile caricare la conservazione dello storico",
                    saveError: "Impossibile salvare la conservazione dello storico",
                    saved: "Conservazione dello storico aggiornata",
                }}
            />
            <RetentionDaysRow
                id="log-retention-days"
                label="Log delle azioni"
                min={1}
                max={90}
                load={async () => (await getLogRetention()).maxDays}
                save={async (days) => (await updateLogRetention(days)).maxDays}
                messages={{
                    loadError: "Impossibile caricare la conservazione dei log",
                    saveError: "Impossibile salvare la conservazione dei log",
                    saved: "Conservazione log aggiornata",
                }}
            />
        </div>
    </SettingsCard>
);

export default DataRetentionCard;
