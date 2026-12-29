import { useEffect, useState, type ReactNode } from "react";
import { Check, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import CustomAccentPanel from "@/components/settings/customAccentPanel";
import SegmentedControl from "@/components/segmented-control";
import { SettingsCard, SettingsSection } from "@/components/settings/settingsUi";
import { useTheme } from "@/components/use-theme";
import {
    applyPreference,
    cornerRadiusPresets,
    fontSizes,
    getStoredCustomAccent,
    getStoredPreference,
    motionOptions,
    setStoredCustomAccent,
    setStoredPreference,
    tableDensities,
    tableRowIntensities,
    themeAccentPresets,
    type AppearancePreferenceName,
} from "@/lib/theme";
import { analyzeAccent, isAccentHex } from "@/lib/colorContrast";
import { handleRadioGroupKeyDown, radioTabIndex } from "@/lib/radioGroup";
import { cn } from "@/lib/utils";

const modeOptions = [
    { value: "light", label: "Chiaro" },
    { value: "dark", label: "Scuro" },
    { value: "system", label: "Sistema" },
] as const;

const toSegmentOptions = <Key extends string>(items: readonly { key: Key; label: string }[]) =>
    items.map((item) => ({ value: item.key, label: item.label }));

/**
 * Una scelta su una riga: etichetta e spiegazione a sinistra, il controllo a destra. Prima ogni
 * scelta era una card con tre o quattro riquadri grandi (icona, titolo, descrizione), e la
 * sezione Tema erano nove card da scorrere. Sotto i 512px di sezione (`@lg`, la sezione è un
 * `@container` in SettingsPage) il controllo va sotto l'etichetta e prende tutta la larghezza.
 */
const SettingRow = ({
    id,
    label,
    description,
    children,
}: {
    /** L'ancora a cui porta la ricerca delle impostazioni (`settingsSearch.ts`). */
    id: string;
    label: string;
    description: string;
    children: ReactNode;
}) => (
    <div id={id} className="grid scroll-mt-4 gap-2 py-3 @lg:grid-cols-[minmax(0,1fr)_auto] @lg:items-center @lg:gap-6">
        <div className="grid gap-0.5">
            <span className="text-sm font-semibold">{label}</span>
            <span className="text-xs text-muted-foreground">{description}</span>
        </div>
        {children}
    </div>
);

/** Il titoletto di un gruppo di righe, come quelli dei gruppi nel menu delle Impostazioni. */
const RowGroupTitle = ({ children }: { children: ReactNode }) => (
    <p className="pt-1 text-xs font-bold tracking-wider text-foreground/60 uppercase">{children}</p>
);

// Le opzioni di un gruppo sono larghe quanto la più lunga (`SegmentedControl` è una griglia a
// colonne uguali); su telefono il gruppo occupa tutta la riga.
const segmentClasses = "w-full @lg:w-auto";

const ThemeSettingsSection = () => {
    const { theme, setTheme } = useTheme();
    const [selected, setSelected] = useState(() => ({
        accent: getStoredPreference("accent") ?? "default",
        rowIntensity: getStoredPreference("rowIntensity") ?? "default",
        density: getStoredPreference("density") ?? "default",
        fontSize: getStoredPreference("fontSize") ?? "default",
        motion: getStoredPreference("motion") ?? "default",
        radius: getStoredPreference("radius") ?? "default",
    }));

    useEffect(() => {
        applyPreference("accent", selected.accent);
    }, [selected.accent]);

    const handleSelect = <Name extends AppearancePreferenceName>(name: Name, value: (typeof selected)[Name]) => {
        setSelected((current) => ({ ...current, [name]: value }));
        setStoredPreference(name, value);
        applyPreference(name, value);
    };

    // Parte dal colore personalizzato già salvato, o da quello della preimpostazione che si lascia
    // se regge la verifica del contrasto: così il passaggio a "Personalizzato" non cambia l'aspetto.
    const handleSelectCustomAccent = () => {
        const fromPreset = themeAccentPresets.find((preset) => preset.key === selected.accent)?.primary.toLowerCase();
        const start =
            getStoredCustomAccent() ??
            (isAccentHex(fromPreset) && analyzeAccent(fromPreset).ok ? fromPreset : "#2a75b9");

        setStoredCustomAccent(start);
        handleSelect("accent", "custom");
    };

    const handleCustomAccentChange = (hex: string) => {
        setStoredCustomAccent(hex);
        applyPreference("accent", "custom");
    };

    // Non tocca la modalità chiara/scura/sistema: è una scelta a sé, non una delle cinque
    // personalizzazioni d'aspetto qui sotto.
    const handleResetDefaults = () => {
        handleSelect("accent", "default");
        setStoredCustomAccent(null);
        handleSelect("radius", "default");
        handleSelect("rowIntensity", "default");
        handleSelect("density", "default");
        handleSelect("fontSize", "default");
        handleSelect("motion", "default");
        toast.success("Aspetto ripristinato ai valori predefiniti");
    };

    const selectedAccent = themeAccentPresets.find((preset) => preset.key === selected.accent);
    const hasAccent = selectedAccent !== undefined || selected.accent === "custom";
    const selectedIntensity = tableRowIntensities.find((intensity) => intensity.key === selected.rowIntensity);

    return (
        <SettingsSection>
            {/* Le sei scelte d'aspetto in una card sola, a righe. Il ripristino sta nell'intestazione
                della card che azzera, e la descrizione dice che la modalità resta com'è. */}
            <SettingsCard
                title="Aspetto"
                description="Seguono il tuo account su ogni dispositivo. «Ripristina predefiniti» non cambia la modalità chiara o scura."
                action={
                    <Button type="button" variant="outline" onClick={handleResetDefaults}>
                        <RotateCcw className="size-4" />
                        Ripristina predefiniti
                    </Button>
                }
            >
                <div>
                    <RowGroupTitle>Generale</RowGroupTitle>
                    <div className="divide-y">
                        <SettingRow
                            id="search-mode"
                            label="Modalità"
                            description="Chiara, scura o come il sistema operativo."
                        >
                            <SegmentedControl
                                id="theme-mode"
                                aria-label="Modalità"
                                className={segmentClasses}
                                value={theme}
                                options={modeOptions}
                                onChange={setTheme}
                            />
                        </SettingRow>
                        <SettingRow
                            id="search-accent"
                            label="Colore principale"
                            description={`${selected.accent === "custom" ? "Personalizzato" : (selectedAccent?.label ?? "Predefinito")}: pulsanti, barra laterale e accenti.`}
                        >
                            <div
                                role="radiogroup"
                                aria-label="Colore principale"
                                onKeyDown={handleRadioGroupKeyDown}
                                className="flex flex-wrap gap-1.5"
                            >
                                {themeAccentPresets.map((preset, index) => {
                                    const isSelected = selected.accent === preset.key;

                                    return (
                                        <button
                                            key={preset.key}
                                            type="button"
                                            role="radio"
                                            aria-checked={isSelected}
                                            tabIndex={radioTabIndex(isSelected, hasAccent, index)}
                                            aria-label={preset.label}
                                            title={`${preset.label} - ${preset.description}`}
                                            onClick={() => handleSelect("accent", preset.key)}
                                            className={cn(
                                                "flex size-7 cursor-pointer items-center justify-center rounded-(--radius-pill) ring-offset-2 ring-offset-card transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                                isSelected
                                                    ? "ring-2 ring-foreground"
                                                    : "hover:ring-2 hover:ring-foreground/40"
                                            )}
                                            style={{ backgroundColor: preset.primary }}
                                        >
                                            {isSelected ? (
                                                <Check
                                                    aria-hidden="true"
                                                    className="size-4"
                                                    style={{ color: preset.primaryForeground }}
                                                    strokeWidth={3}
                                                />
                                            ) : null}
                                        </button>
                                    );
                                })}
                                <button
                                    type="button"
                                    role="radio"
                                    aria-checked={selected.accent === "custom"}
                                    tabIndex={selected.accent === "custom" ? 0 : -1}
                                    aria-label="Personalizzato"
                                    title="Personalizzato - scegli un colore a piacere, con verifica del contrasto"
                                    onClick={handleSelectCustomAccent}
                                    className={cn(
                                        "flex size-7 cursor-pointer items-center justify-center rounded-(--radius-pill) ring-offset-2 ring-offset-card transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        selected.accent === "custom"
                                            ? "ring-2 ring-foreground"
                                            : "hover:ring-2 hover:ring-foreground/40"
                                    )}
                                    style={{
                                        background:
                                            "conic-gradient(#ef4444, #f59e0b, #22c55e, #06b6d4, #6366f1, #d946ef, #ef4444)",
                                    }}
                                >
                                    {selected.accent === "custom" ? (
                                        <Check
                                            aria-hidden="true"
                                            className="size-4 text-white drop-shadow"
                                            strokeWidth={3}
                                        />
                                    ) : null}
                                </button>
                            </div>
                        </SettingRow>
                        {selected.accent === "custom" ? (
                            <CustomAccentPanel
                                initialHex={getStoredCustomAccent() ?? "#2a75b9"}
                                onChange={handleCustomAccentChange}
                            />
                        ) : null}
                        <SettingRow
                            id="search-radius"
                            label="Angoli"
                            description="Quanto sono arrotondati card, pulsanti e campi."
                        >
                            <SegmentedControl
                                id="theme-radius"
                                aria-label="Angoli"
                                className={segmentClasses}
                                value={selected.radius}
                                options={toSegmentOptions(cornerRadiusPresets)}
                                onChange={(value) => handleSelect("radius", value)}
                            />
                        </SettingRow>
                        <SettingRow
                            id="search-font-size"
                            label="Dimensione testo"
                            description="Scala il testo e gli elementi di tutta l'app."
                        >
                            <SegmentedControl
                                id="theme-font-size"
                                aria-label="Dimensione testo"
                                className={segmentClasses}
                                value={selected.fontSize}
                                options={toSegmentOptions(fontSizes)}
                                onChange={(value) => handleSelect("fontSize", value)}
                            />
                        </SettingRow>
                        <SettingRow
                            id="search-motion"
                            label="Animazioni"
                            description={
                                motionOptions.find((option) => option.key === selected.motion)?.description ??
                                "Transizioni e animazioni dell'interfaccia."
                            }
                        >
                            <SegmentedControl
                                id="theme-motion"
                                aria-label="Animazioni"
                                className={segmentClasses}
                                value={selected.motion}
                                options={toSegmentOptions(motionOptions)}
                                onChange={(value) => handleSelect("motion", value)}
                            />
                        </SettingRow>
                    </div>
                </div>

                <div className="border-t pt-3">
                    <RowGroupTitle>Tabelle</RowGroupTitle>
                    <div className="divide-y">
                        {/* La descrizione è quella del livello scelto: "Cella ID" da solo non si capisce. */}
                        <SettingRow
                            id="search-row-intensity"
                            label="Colore delle righe"
                            description={selectedIntensity?.description ?? "Quanto sono marcati i colori di stato."}
                        >
                            <SegmentedControl
                                id="theme-row-intensity"
                                aria-label="Colore delle righe"
                                className={segmentClasses}
                                value={selected.rowIntensity}
                                options={toSegmentOptions(tableRowIntensities)}
                                onChange={(value) => handleSelect("rowIntensity", value)}
                            />
                        </SettingRow>
                        <SettingRow id="search-density" label="Densità" description="Quanto sono ravvicinate le righe.">
                            <SegmentedControl
                                id="theme-density"
                                aria-label="Densità"
                                className={segmentClasses}
                                value={selected.density}
                                options={toSegmentOptions(tableDensities)}
                                onChange={(value) => handleSelect("density", value)}
                            />
                        </SettingRow>
                    </div>
                </div>
            </SettingsCard>
        </SettingsSection>
    );
};

export default ThemeSettingsSection;
