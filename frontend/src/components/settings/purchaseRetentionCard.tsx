import { Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SettingsCard } from "@/components/settings/settingsUi";
import { useSettingsForm } from "@/hooks/useSettingsForm";
import { getPurchaseRetention, updatePurchaseRetention, type PurchaseRetentionDto } from "@/lib/api";

const minHistoryDays = 1;
const maxHistoryDays = 365;

type RetentionForm = { historyDays: number | null };
const emptyForm: RetentionForm = { historyDays: null };

/**
 * Per quanti giorni le voci tolte da «Da acquistare» restano nello storico prima che un job orario
 * le cancelli. Solo l'amministratore: sta in Impostazioni › Sistema, che è già riservata a lui.
 */
const PurchaseRetentionCard = () => {
    const {
        formValues: { historyDays },
        setFormValues,
        isLoading,
        isSaving,
        handleSave,
    } = useSettingsForm<PurchaseRetentionDto, RetentionForm>({
        load: getPurchaseRetention,
        // Mai null qui: "Salva" è spento finché il valore non è un intero nell'intervallo.
        save: (values) => updatePurchaseRetention(values.historyDays ?? minHistoryDays),
        toForm: (retention) => ({ historyDays: retention.historyDays }),
        defaultValues: emptyForm,
        messages: {
            loadError: "Impossibile caricare la conservazione dello storico",
            saveError: "Impossibile salvare la conservazione dello storico",
            saved: "Conservazione dello storico aggiornata",
        },
    });
    const isValid =
        historyDays !== null &&
        Number.isInteger(historyDays) &&
        historyDays >= minHistoryDays &&
        historyDays <= maxHistoryDays;

    return (
        <SettingsCard
            id="search-purchase-history"
            title="Storico «Da acquistare»"
            description="Le voci tolte dalla lista restano nello storico e si cancellano da sole dopo questo numero di giorni."
        >
            <div className="flex flex-wrap items-center gap-1.5">
                <Label htmlFor="purchase-history-days" className="text-sm whitespace-nowrap">
                    Storico Da acquistare: giorni
                </Label>
                <Input
                    id="purchase-history-days"
                    type="number"
                    min={minHistoryDays}
                    max={maxHistoryDays}
                    className="w-20 text-center"
                    disabled={isLoading}
                    value={historyDays ?? ""}
                    onChange={(event) => setFormValues({ historyDays: Number(event.target.value) })}
                />
                <Button
                    type="button"
                    variant="outline"
                    disabled={isLoading || isSaving || !isValid}
                    onClick={() => void handleSave()}
                >
                    <Save className="size-4" />
                    {isSaving ? "Salvataggio..." : "Salva"}
                </Button>
            </div>
        </SettingsCard>
    );
};

export default PurchaseRetentionCard;
