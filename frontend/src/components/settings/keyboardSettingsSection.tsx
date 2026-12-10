import { useState } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { SettingsCard, SettingsSection } from "@/components/settings/settingsUi";
import { getStoredKeyboardShortcutsEnabled, setStoredKeyboardShortcutsEnabled } from "@/lib/theme";
import { modifierKey } from "@/lib/utils";

/**
 * Le scorciatoie a un tasto. Stavano in Tema, ma non sono aspetto: una sezione a sé fra le
 * preferenze, perché anche questa vale solo per questo browser e non tocca nessun altro utente.
 */
const KeyboardSettingsSection = () => {
    const [shortcutsEnabled, setShortcutsEnabled] = useState(getStoredKeyboardShortcutsEnabled);

    const handleToggleShortcuts = (enabled: boolean) => {
        setShortcutsEnabled(enabled);
        setStoredKeyboardShortcutsEnabled(enabled);
    };

    return (
        <SettingsSection>
            <SettingsCard
                id="search-shortcuts"
                title="Scorciatoie da tastiera"
                description="Tasti singoli come / per cercare e n per creare. Premi ? per l'elenco completo."
                keepDescriptionOnMobile
            >
                <div className="flex items-start gap-3">
                    <Checkbox
                        id="keyboardShortcutsEnabled"
                        checked={shortcutsEnabled}
                        onCheckedChange={(checked) => handleToggleShortcuts(checked === true)}
                    />
                    <Label htmlFor="keyboardShortcutsEnabled" className="cursor-pointer leading-snug">
                        Attiva le scorciatoie a un tasto
                    </Label>
                </div>
                <p className="text-sm text-muted-foreground">
                    Spegnile se scattano per sbaglio, per esempio con un lettore di schermo o con i comandi vocali.{" "}
                    {modifierKey}+K per la ricerca e i tasti delle finestre restano sempre attivi.
                </p>
            </SettingsCard>
        </SettingsSection>
    );
};

export default KeyboardSettingsSection;
