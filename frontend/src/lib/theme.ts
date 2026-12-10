import { analyzeAccent, isAccentHex } from "@/lib/colorContrast";
import { safeStorage } from "@/lib/safeStorage";

type ThemeAccentPresetKey =
    "default" | "ocean" | "forest" | "olive" | "amber" | "brick" | "rose" | "violet" | "graphite";

type ThemeAccentPreset = {
    key: ThemeAccentPresetKey;
    label: string;
    description: string;
    primary: string;
    primaryForeground: string;
    sidebarPrimary: string;
    sidebarPrimaryForeground: string;
};

/** Le preimpostazioni più `custom`: il colore scelto a mano, salvato a parte (`getStoredCustomAccent`). */
export type AccentKey = ThemeAccentPresetKey | "custom";

export type TableRowIntensityKey = "soft" | "default" | "medium" | "strong";

type TableRowIntensity = {
    key: TableRowIntensityKey;
    label: string;
    description: string;
};

type CornerRadiusKey = "square" | "default" | "round";

type CornerRadiusPreset = {
    key: CornerRadiusKey;
    label: string;
    description: string;
    radius: string;
};

export type TableDensityKey = "compact" | "default" | "comfortable";

type TableDensity = {
    key: TableDensityKey;
    label: string;
    description: string;
};

export type FontSizeKey = "sm" | "default" | "lg";

/** Presenti (`default`), Assenti (`off`) o come il sistema operativo (`system`). */
export type MotionKey = "default" | "off" | "system";

type Motion = {
    key: MotionKey;
    label: string;
    description: string;
};

type FontSize = {
    key: FontSizeKey;
    label: string;
    description: string;
};

/**
 * "Tutte le righe" espresso come numero, non come valore speciale tipo `"all"`.
 *
 * `pageSize` attraversa dodici pagine, i loro hook di caricamento, la query verso l'API e il
 * calcolo di "Visualizzati X-Y di Z": una stringa in mezzo a quei numeri avrebbe richiesto un
 * caso a parte in ognuno di quei punti. Con un numero grande non cambia niente a valle —
 * `totalPages` diventa 1, i controlli di pagina spariscono da soli, il conteggio dice
 * "Visualizzati 1-16 di 16" — e la risposta resta nella forma paginata `items + totalItems`
 * invece di quella non paginata (array semplice), che avrebbe voluto dire due forme di
 * risposta da gestire in ogni tabella.
 *
 * Non è però mai un numero di righe da chiedere al server: è solo il segno che la preferenza
 * salvata usa per dire "Tutte" (`useListAccumulation` lo riconosce e chiede le righe a blocchi di
 * 100 mentre si scorre, `accumulate` di `usePaginatedRows`). Prima valeva davvero 5000 righe in una
 * richiesta sola, e oltre quelle il resto spariva in silenzio; ora non c'è un tetto.
 */
export const allTableRowsPageSize = 5000;

export type TableRowsPerPageKey = 10 | 20 | 50 | typeof allTableRowsPageSize;

type TableRowsPerPage = {
    key: TableRowsPerPageKey;
    label: string;
    description: string;
};

const accentStorageKey = "easylab-web-theme-accent";
const customAccentStorageKey = "easylab-web-theme-accent-custom";
// Su <html> quando il colore principale è quello personalizzato: `index.css` ne legge le variabili
// `--custom-primary*` e le assegna a `--primary` nei due temi (chiaro e variante scura).
const customAccentAttribute = "data-accent";
const tableRowIntensityStorageKey = "easylab-web-table-row-intensity";
const tableRowIntensityAttribute = "data-table-row-intensity";
const cornerRadiusStorageKey = "easylab-web-corner-radius";
const defaultRadius = "0.45rem";
const tableDensityStorageKey = "easylab-web-table-density";
const tableDensityAttribute = "data-table-density";
const fontSizeStorageKey = "easylab-web-font-size";
const fontSizeAttribute = "data-font-size";
const motionStorageKey = "easylab-web-motion";
export const motionAttribute = "data-motion";
const tableRowsPerPageStorageKey = "easylab-web-table-rows-per-page";
const tableColumnWidthsStorageKey = "easylab-web-table-column-widths";
const tableHiddenColumnsStorageKey = "easylab-web-table-hidden-columns";
const tableColumnOrderStorageKey = "easylab-web-table-column-order";
const keyboardShortcutsStorageKey = "easylab-web-keyboard-shortcuts";

export const cornerRadiusPresets: CornerRadiusPreset[] = [
    {
        key: "square",
        label: "Squadrato",
        description: "Angoli quasi dritti, stile tecnico.",
        radius: "0.125rem",
    },
    {
        key: "default",
        label: "Normale",
        description: "L'arrotondamento attuale dell'app.",
        radius: defaultRadius,
    },
    {
        key: "round",
        label: "Arrotondato",
        description: "Angoli più morbidi su card e pulsanti.",
        radius: "0.75rem",
    },
];

export const tableDensities: TableDensity[] = [
    {
        key: "compact",
        label: "Compatta",
        description: "Righe ravvicinate per vedere più dati insieme.",
    },
    {
        key: "default",
        label: "Normale",
        description: "Spaziatura standard delle righe.",
    },
    {
        key: "comfortable",
        label: "Comoda",
        description: "Righe più alte, più facili da leggere.",
    },
];

export const fontSizes: FontSize[] = [
    {
        key: "sm",
        label: "Piccolo",
        description: "Più contenuto visibile senza scorrere.",
    },
    {
        key: "default",
        label: "Medio",
        description: "Dimensione standard dell'app.",
    },
    {
        key: "lg",
        label: "Grande",
        description: "Testo più leggibile su schermi grandi.",
    },
];

export const motionOptions: Motion[] = [
    {
        key: "default",
        label: "Presenti",
        description: "Transizioni e animazioni sempre attive, anche se il sistema chiede di ridurle.",
    },
    {
        key: "off",
        label: "Assenti",
        description: "Nessuna animazione: finestre, menu e scorrimenti sono istantanei.",
    },
    {
        key: "system",
        label: "Sistema",
        description: "Segue l'impostazione «Riduci movimento» del sistema operativo.",
    },
];

export const tableRowsPerPageOptions: TableRowsPerPage[] = [
    {
        key: 10,
        label: "10",
        description: "Meno righe, pagine più veloci da scorrere.",
    },
    {
        key: 20,
        label: "20",
        description: "Compromesso tra scroll e numero di pagine.",
    },
    {
        key: 50,
        label: "50",
        description: "Più righe per pagina, meno cambi pagina.",
    },
    {
        key: allTableRowsPageSize,
        label: "Tutte",
        description: "Una pagina sola: le righe arrivano mentre si scorre.",
    },
];

export const tableRowIntensities: TableRowIntensity[] = [
    {
        key: "default",
        label: "Cella ID",
        description: "Riga neutra, colorata solo la cella dell'ID.",
    },
    {
        key: "soft",
        label: "Tenue",
        description: "Sfondo velato e leggero.",
    },
    {
        key: "medium",
        label: "Media",
        description: "Colore pieno con testo bianco.",
    },
    {
        key: "strong",
        label: "Intensa",
        description: "Colore carico e marcato.",
    },
];

export const themeAccentPresets: ThemeAccentPreset[] = [
    {
        key: "default",
        label: "Predefinito",
        description: "Mantiene il blu attuale dell'app.",
        primary: "#2A75B9",
        primaryForeground: "oklch(0.977 0.013 236.62)",
        sidebarPrimary: "#2A75B9",
        sidebarPrimaryForeground: "oklch(0.977 0.013 236.62)",
    },
    {
        key: "ocean",
        label: "Oceano",
        description: "Toni più freddi e tecnici.",
        primary: "#0F766E",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#0F766E",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
    },
    {
        key: "forest",
        label: "Bosco",
        description: "Verde professionale e pulito.",
        primary: "#2F855A",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#2F855A",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
    },
    {
        key: "olive",
        label: "Oliva",
        description: "Verde caldo, più chiaro del bosco.",
        primary: "#57801F",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#57801F",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
    },
    {
        key: "amber",
        label: "Ambra",
        description: "Caldo e molto visibile.",
        primary: "#B7791F",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#B7791F",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
    },
    {
        key: "brick",
        label: "Mattone",
        description: "Rosso terracotta, molto visibile.",
        primary: "#B34432",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#B34432",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
    },
    {
        key: "rose",
        label: "Rosa",
        description: "Accento deciso per il laboratorio.",
        primary: "#C05678",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#C05678",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
    },
    {
        key: "violet",
        label: "Viola",
        description: "Accento freddo e ben riconoscibile.",
        primary: "#6D4AAF",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#6D4AAF",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
    },
    {
        key: "graphite",
        label: "Grafite",
        description: "Grigio sobrio, senza colore dominante.",
        primary: "#4A5568",
        primaryForeground: "oklch(0.985 0 0)",
        sidebarPrimary: "#4A5568",
        sidebarPrimaryForeground: "oklch(0.985 0 0)",
        // Le serie dei grafici restano distinguibili anche qui: un accento neutro non è una
        // richiesta di grafici grigi, che sarebbero illeggibili. La saturazione è bassa —
        // il tono sobrio resta — ma le tinte sono ben separate fra loro.
    },
];

const getThemeRoot = () => document.documentElement;

type AppearancePreferenceValues = {
    accent: AccentKey;
    rowIntensity: TableRowIntensityKey;
    radius: CornerRadiusKey;
    density: TableDensityKey;
    fontSize: FontSizeKey;
    motion: MotionKey;
};

export type AppearancePreferenceName = keyof AppearancePreferenceValues;

type AppearancePreferenceDefinition<Key extends string> = {
    storageKey: string;
    keys: readonly Key[];
    // Riceve solo valori diversi da "default": il ritorno al default passa sempre da `reset`.
    apply: (key: Key) => void;
    reset: () => void;
};

// Attributo su <html>: i valori veri stanno in index.css, qui basta marcare la radice. Il
// default non ha bisogno di attributo perché è quello dichiarato su :root.
const rootAttributeDefinition = <Key extends string>(
    storageKey: string,
    attribute: string,
    keys: readonly Key[]
): AppearancePreferenceDefinition<Key> => ({
    storageKey,
    keys,
    apply: (key) => getThemeRoot().setAttribute(attribute, key),
    reset: () => getThemeRoot().removeAttribute(attribute),
});

const accentCssVariables = [
    "--primary",
    "--primary-foreground",
    "--sidebar-primary",
    "--sidebar-primary-foreground",
] as const;

const customAccentCssVariables = [
    "--custom-primary",
    "--custom-primary-foreground",
    "--custom-primary-dark",
    "--custom-primary-dark-foreground",
] as const;

const clearAccentStyles = () => {
    const root = getThemeRoot();

    [...accentCssVariables, ...customAccentCssVariables].forEach((variable) => root.style.removeProperty(variable));
    root.removeAttribute(customAccentAttribute);
};

/** Il colore principale scelto a mano (`#rrggbb`), o `null` se non ce n'è uno valido. */
export const getStoredCustomAccent = (): string | null => {
    const stored = safeStorage.get(customAccentStorageKey);

    return isAccentHex(stored) ? stored.toLowerCase() : null;
};

export const setStoredCustomAccent = (hex: string | null) => {
    if (!hex || !isAccentHex(hex)) {
        safeStorage.remove(customAccentStorageKey);
        return;
    }

    safeStorage.set(customAccentStorageKey, hex.toLowerCase());
};

/**
 * Scrive le variabili del colore personalizzato su <html>: il chiaro e la variante per il tema
 * scuro (schiarita da `analyzeAccent` se il colore sullo scuro non si vedrebbe), ognuno con il suo
 * testo bianco o quasi nero. Non scrive `--primary` direttamente: la regola in `index.css` sceglie
 * la coppia giusta in base al tema, così il cambio di tema non richiede di rifare niente qui.
 * `--ring` e `--primary-text` seguono da soli: derivano da `--primary`.
 */
const applyCustomAccent = (hex: string) => {
    const analysis = analyzeAccent(hex);
    const root = getThemeRoot();

    accentCssVariables.forEach((variable) => root.style.removeProperty(variable));
    root.style.setProperty("--custom-primary", analysis.hex);
    root.style.setProperty("--custom-primary-foreground", analysis.foreground);
    root.style.setProperty("--custom-primary-dark", analysis.darkHex);
    root.style.setProperty("--custom-primary-dark-foreground", analysis.darkForeground);
    root.setAttribute(customAccentAttribute, "custom");
};

// Le cinque preferenze d'aspetto (accento, intensità righe, raggio, densità, dimensione testo)
// erano quindici funzioni quasi uguali, get/set/apply per ciascuna, che cambiavano solo per
// chiave di storage e per come si applicano (attributo su <html> o variabili CSS). Ora sono
// una tabella di definizioni e tre funzioni generiche: aggiungerne una sesta è una voce qui.
const appearancePreferences: {
    [Name in AppearancePreferenceName]: AppearancePreferenceDefinition<AppearancePreferenceValues[Name]>;
} = {
    accent: {
        storageKey: accentStorageKey,
        keys: [...themeAccentPresets.map((preset) => preset.key), "custom"],
        apply: (key) => {
            if (key === "custom") {
                // Un valore "custom" senza colore valido (storage manomesso) vale il predefinito.
                const hex = getStoredCustomAccent();

                if (hex) {
                    applyCustomAccent(hex);
                } else {
                    clearAccentStyles();
                }

                return;
            }

            const preset = themeAccentPresets.find((item) => item.key === key);

            if (!preset) {
                return;
            }

            const root = getThemeRoot();

            clearAccentStyles();
            root.style.setProperty("--primary", preset.primary);
            root.style.setProperty("--primary-foreground", preset.primaryForeground);
            root.style.setProperty("--sidebar-primary", preset.sidebarPrimary);
            root.style.setProperty("--sidebar-primary-foreground", preset.sidebarPrimaryForeground);
        },
        reset: clearAccentStyles,
    },
    rowIntensity: rootAttributeDefinition(
        tableRowIntensityStorageKey,
        tableRowIntensityAttribute,
        tableRowIntensities.map((intensity) => intensity.key)
    ),
    radius: {
        storageKey: cornerRadiusStorageKey,
        keys: cornerRadiusPresets.map((preset) => preset.key),
        apply: (key) => {
            const preset = cornerRadiusPresets.find((item) => item.key === key);

            if (!preset) {
                return;
            }

            getThemeRoot().style.setProperty("--radius", preset.radius);
        },
        reset: () => getThemeRoot().style.removeProperty("--radius"),
    },
    density: rootAttributeDefinition(
        tableDensityStorageKey,
        tableDensityAttribute,
        tableDensities.map((density) => density.key)
    ),
    fontSize: rootAttributeDefinition(
        fontSizeStorageKey,
        fontSizeAttribute,
        fontSizes.map((fontSize) => fontSize.key)
    ),
    // A differenza delle altre l'attributo c'è sempre ("on" è il default): `index.css` e
    // `lib/motion.ts` leggono i tre valori `on | off | system` e non devono indovinare cosa
    // significhi un attributo assente.
    motion: {
        storageKey: motionStorageKey,
        keys: motionOptions.map((option) => option.key),
        apply: (key) => getThemeRoot().setAttribute(motionAttribute, key),
        reset: () => getThemeRoot().setAttribute(motionAttribute, "on"),
    },
};

// L'indicizzazione con un nome generico dà un'unione di definizioni, non la definizione di
// quel nome: il cast lega di nuovo il tipo del valore al nome, in un punto solo.
const getPreferenceDefinition = <Name extends AppearancePreferenceName>(name: Name) =>
    appearancePreferences[name] as AppearancePreferenceDefinition<AppearancePreferenceValues[Name]>;

export const getStoredPreference = <Name extends AppearancePreferenceName>(
    name: Name
): AppearancePreferenceValues[Name] | null => {
    const definition = getPreferenceDefinition(name);
    const storedValue = safeStorage.get(definition.storageKey) as AppearancePreferenceValues[Name] | null;

    return definition.keys.some((key) => key === storedValue) ? storedValue : null;
};

export const setStoredPreference = <Name extends AppearancePreferenceName>(
    name: Name,
    value: AppearancePreferenceValues[Name] | null
) => {
    const { storageKey } = getPreferenceDefinition(name);

    if (!value || value === "default") {
        safeStorage.remove(storageKey);
        return;
    }

    safeStorage.set(storageKey, value);
};

export const applyPreference = <Name extends AppearancePreferenceName>(
    name: Name,
    value: AppearancePreferenceValues[Name] | null
) => {
    const definition = getPreferenceDefinition(name);

    if (!value || value === "default") {
        definition.reset();
        return;
    }

    definition.apply(value);
};

/**
 * Applica a `<html>` tutte le preferenze d'aspetto salvate. Gira all'avvio e dopo che le
 * preferenze del server sono arrivate nel browser (`easylab:prefs-hydrated`), perché il tema
 * dell'account che accede può non essere quello che il browser aveva.
 */
export const applyStoredAppearance = () => {
    applyPreference("accent", getStoredPreference("accent"));
    applyPreference("rowIntensity", getStoredPreference("rowIntensity"));
    applyPreference("density", getStoredPreference("density"));
    applyPreference("fontSize", getStoredPreference("fontSize"));
    applyPreference("radius", getStoredPreference("radius"));
    applyPreference("motion", getStoredPreference("motion"));
};

const parseTableRowsPerPage = (rawValue: string | null): TableRowsPerPageKey | null => {
    const storedValue = Number(rawValue);

    return tableRowsPerPageOptions.find((option) => option.key === storedValue)?.key ?? null;
};

/**
 * Ogni tabella ha la sua chiave: il numero di righe è una scelta che dipende dalla pagina
 * (cento interventi hanno senso, cento dispositivi no), e prima era un'unica impostazione
 * globale sepolta in Impostazioni > Tema.
 *
 * Quando per quella tabella non c'è ancora un valore si ricade sulla vecchia chiave globale,
 * così chi l'aveva già configurata non se la vede resettare al primo aggiornamento. Per lo
 * stesso motivo qui il valore si scrive sempre, anche quando è 10: con il fallback attivo,
 * cancellare la chiave (come faceva la versione globale) significherebbe tornare al valore
 * legacy invece che al default.
 */
/**
 * `defaultPageSize`: il valore di partenza di una tabella che ne vuole uno suo (es. «Da acquistare»
 * parte da Tutte). Vince sul vecchio valore globale, ma non su quello scelto per quella tabella.
 */
export const getStoredTableRowsPerPage = (
    tableKey: string,
    defaultPageSize?: TableRowsPerPageKey
): TableRowsPerPageKey => {
    const perTableValue = parseTableRowsPerPage(safeStorage.get(`${tableRowsPerPageStorageKey}:${tableKey}`));

    if (perTableValue) {
        return perTableValue;
    }

    if (defaultPageSize) {
        return defaultPageSize;
    }

    return parseTableRowsPerPage(safeStorage.get(tableRowsPerPageStorageKey)) ?? 10;
};

export const setStoredTableRowsPerPage = (tableKey: string, pageSize: TableRowsPerPageKey) => {
    safeStorage.set(`${tableRowsPerPageStorageKey}:${tableKey}`, String(pageSize));
};

/**
 * Larghezze delle colonne trascinate dall'utente, una mappa `chiave colonna -> pixel`.
 *
 * Come per le righe per pagina la chiave è per tabella, ma qui senza fallback su un valore
 * globale: una larghezza ha senso solo per la colonna che l'ha misurata, e "Cliente" negli
 * interventi non è la stessa colonna di "Cliente" nelle schede.
 *
 * Dal primo trascinamento in poi la mappa contiene **tutte** le colonne della tabella, non
 * solo quelle spostate a mano: la larghezza naturale delle altre dipende dalle righe che
 * erano a schermo quando è stata misurata, quindi lasciarle senza voce le faceva cambiare da
 * sole a ogni visita. Le chiavi restano quelle delle colonne, così una colonna aggiunta o
 * rinominata in seguito non eredita per sbaglio la misura di un'altra: semplicemente non ha
 * ancora una voce e ricade sulla misura naturale.
 */
export const getStoredTableColumnWidths = (tableKey: string): Record<string, number> => {
    const rawValue = safeStorage.get(`${tableColumnWidthsStorageKey}:${tableKey}`);

    if (!rawValue) {
        return {};
    }

    try {
        const parsedValue: unknown = JSON.parse(rawValue);

        if (typeof parsedValue !== "object" || parsedValue === null || Array.isArray(parsedValue)) {
            return {};
        }

        // Il contenuto arriva da localStorage, quindi può essere qualunque cosa: si tengono
        // solo le voci numeriche plausibili invece di fidarsi della forma salvata.
        return Object.fromEntries(
            Object.entries(parsedValue as Record<string, unknown>).filter(
                (entry): entry is [string, number] =>
                    typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] > 0
            )
        );
    } catch {
        return {};
    }
};

export const setStoredTableColumnWidths = (tableKey: string, widths: Record<string, number>) => {
    const storageKey = `${tableColumnWidthsStorageKey}:${tableKey}`;

    if (Object.keys(widths).length === 0) {
        safeStorage.remove(storageKey);
        return;
    }

    safeStorage.set(storageKey, JSON.stringify(widths));
};

/**
 * Le colonne nascoste dal menu "Colonne" di una tabella, per chiave di tabella come le
 * larghezze. Si tengono i nomi delle colonne nascoste e non di quelle visibili: una colonna
 * aggiunta in futuro compare da sola, invece di restare nascosta a chi aveva già scelto.
 */
export const getStoredHiddenColumns = (tableKey: string, defaultHiddenKeys: readonly string[] = []): string[] => {
    try {
        const storedValue = safeStorage.get(`${tableHiddenColumnsStorageKey}:${tableKey}`);

        // Nessuna scelta salvata: valgono le colonne nascoste di default della tabella.
        if (storedValue == null) {
            return [...defaultHiddenKeys];
        }

        const parsedValue: unknown = JSON.parse(storedValue);

        return Array.isArray(parsedValue) ? parsedValue.filter((item): item is string => typeof item === "string") : [];
    } catch {
        return [...defaultHiddenKeys];
    }
};

export const setStoredHiddenColumns = (
    tableKey: string,
    columnKeys: readonly string[],
    defaultHiddenKeys: readonly string[] = []
) => {
    const storageKey = `${tableHiddenColumnsStorageKey}:${tableKey}`;
    const isDefault =
        columnKeys.length === defaultHiddenKeys.length && columnKeys.every((key) => defaultHiddenKeys.includes(key));

    // Senza localStorage (dati del sito bloccati, quota) `safeStorage` non lancia: la scelta
    // vale finché la pagina resta aperta, che è comunque meglio di un errore.
    // Come per le altre preferenze si salva solo ciò che si discosta dal predefinito: anche una
    // lista vuota, quando di default qualcosa è nascosto ("Mostra tutte" è una scelta).
    if (isDefault) {
        safeStorage.remove(storageKey);
        return;
    }

    safeStorage.set(storageKey, JSON.stringify(columnKeys));
};

/**
 * L'ordine delle colonne scelto dall'utente per una tabella, per chiave di tabella come le
 * larghezze. Sono le chiavi delle colonne nell'ordine voluto; chi legge ignora quelle sparite e
 * rimette al loro posto quelle nuove (vedi `useColumnOrder`). Un contenuto illeggibile o non
 * valido vale "nessuna scelta": `[]`.
 */
export const getStoredColumnOrder = (tableKey: string): string[] => {
    try {
        const storedValue = safeStorage.get(`${tableColumnOrderStorageKey}:${tableKey}`);

        if (storedValue == null) {
            return [];
        }

        const parsedValue: unknown = JSON.parse(storedValue);

        return Array.isArray(parsedValue) ? parsedValue.filter((item): item is string => typeof item === "string") : [];
    } catch {
        return [];
    }
};

/**
 * Come per le altre preferenze si salva solo ciò che si discosta dal predefinito: un ordine
 * vuoto o uguale a `defaultKeys` ("Ripristina ordine") toglie la chiave.
 */
export const setStoredColumnOrder = (
    tableKey: string,
    columnKeys: readonly string[],
    defaultKeys: readonly string[] = []
) => {
    const storageKey = `${tableColumnOrderStorageKey}:${tableKey}`;
    const isDefault =
        columnKeys.length === defaultKeys.length && columnKeys.every((key, index) => key === defaultKeys[index]);

    if (columnKeys.length === 0 || isDefault) {
        safeStorage.remove(storageKey);
        return;
    }

    safeStorage.set(storageKey, JSON.stringify(columnKeys));
};

/**
 * Le scorciatoie a un tasto ("/", "n", "r", "i"), attive se non c'è una scelta salvata.
 *
 * Si possono spegnere perché una lettera nuda scatta anche per sbaglio: con un lettore di
 * schermo che usa le lettere per muoversi nella pagina, con i comandi vocali, o semplicemente
 * battendo un tasto con il focus fuori dai campi (WCAG 2.1.4). Si salva solo lo spegnimento,
 * come per le altre preferenze: il valore predefinito non occupa una voce.
 *
 * Si legge a ogni tasto premuto (vedi `usePageShortcut`), non una volta all'avvio: così
 * l'interruttore in Impostazioni vale subito, senza ricaricare la pagina.
 */
export const getStoredKeyboardShortcutsEnabled = () => safeStorage.get(keyboardShortcutsStorageKey) !== "off";

export const setStoredKeyboardShortcutsEnabled = (enabled: boolean) => {
    if (enabled) {
        safeStorage.remove(keyboardShortcutsStorageKey);
        return;
    }

    safeStorage.set(keyboardShortcutsStorageKey, "off");
};
