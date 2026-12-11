import { Save } from "lucide-react";
import { LoadErrorState } from "@/components/entity-card-list";
import { FieldError } from "@/components/form-field";
import { fieldErrorId, fieldProps } from "@/lib/formField";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SettingsCard } from "@/components/settings/settingsUi";
import { useSettingsForm } from "@/hooks/useSettingsForm";
import { getLogRetention, getPurchaseRetention, updateLogRetention, updatePurchaseRetention } from "@/lib/api";

/**
 * I giorni restano la stringa scritta nel campo: con `Number(...)` svuotarlo mostrava "0" e non si
 * poteva riscrivere da zero. Si converte solo per validare e per salvare.
 */
type DaysForm = { days: string };
const emptyForm: DaysForm = { days: "" };

/**
 * Una riga "quanti giorni si tiene": campo e "Salva" suoi, perché ogni valore ha il suo endpoint e
 * il suo intervallo. Vuoto finché il valore non è arrivato e "Salva" spento; se il caricamento
 * fallisce al posto del campo c'è "Riprova", non un campo vuoto che sembra un valore da scrivere.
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
        loadFailed,
        reload,
        isSaving,
        handleSave,
    } = useSettingsForm<number, DaysForm>({
        load,
        // "Salva" è spento finché il testo non è un intero nell'intervallo.
        save: (values) => save(Number(values.days)),
        toForm: (value) => ({ days: String(value) }),
        defaultValues: emptyForm,
        messages,
    });
    const parsedDays = Number(days);
    const isValid = days.trim() !== "" && Number.isInteger(parsedDays) && parsedDays >= min && parsedDays <= max;
    const rangeHint = `Da ${min} a ${max} giorni`;
    // Vuoto non è un errore (è il campo appena svuotato per riscriverlo): "Salva" resta spento e
    // l'intervallo è già scritto sotto. L'errore compare quando c'è un valore fuori intervallo.
    const error = days.trim() !== "" && !isValid ? `Inserisci un numero intero ${rangeHint.toLowerCase()}` : undefined;
    const hintId = `${id}-hint`;

    if (loadFailed) {
        return <LoadErrorState message={`${messages.loadError}: ${label}`} onRetry={() => void reload()} />;
    }

    return (
        <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-1.5">
                <Label htmlFor={id} className="min-w-56 text-sm">
                    {label}
                </Label>
                <div className="relative">
                    <Input
                        {...fieldProps(id, { error })}
                        aria-describedby={error ? `${fieldErrorId(id)} ${hintId}` : hintId}
                        type="number"
                        min={min}
                        max={max}
                        className="w-20 text-center"
                        disabled={isLoading}
                        value={days}
                        onChange={(event) => setFormValues({ days: event.target.value })}
                    />
                    <FieldError id={id} error={error} />
                </div>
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
            <p id={hintId} className="text-xs text-muted-foreground">
                {rangeHint}
            </p>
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
