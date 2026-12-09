/**
 * Contrasto dei colori secondo WCAG 2.x e verifica del colore principale personalizzato.
 *
 * Il colore principale (`--primary`) fa da sfondo ai pulsanti, da riempimento a interruttori e
 * caselle, da anello di focus e da voce attiva della barra laterale. Quindi vanno bene due cose:
 * il testo sopra (almeno 4,5:1, WCAG 1.4.3) e il colore stesso sullo sfondo pagina (almeno 3:1
 * per gli elementi dell'interfaccia, WCAG 1.4.11), nei due temi.
 */

export const accentHexPattern = /^#[0-9a-f]{6}$/i;

/** Soglie WCAG: testo normale (1.4.3) ed elementi dell'interfaccia (1.4.11). */
export const minTextContrast = 4.5;
export const minUiContrast = 3;

/**
 * Gli sfondi pagina di `index.css` (`--background`) espressi in sRGB: oklch(0.95 0.01 250) in
 * chiaro e oklch(0.15 0.012 250) in scuro. Sono approssimazioni al valore esadecimale più vicino:
 * `index.css` resta la fonte, qui basta un valore che dia lo stesso rapporto al decimale.
 */
export const lightBackgroundHex = "#eff2f7";
export const darkBackgroundHex = "#0b0e13";

/** Il testo sui pulsanti: bianco o un quasi nero, a seconda di quale contrasta di più. */
export const whiteHex = "#ffffff";
export const nearBlackHex = "#0a0a0a";

export const isAccentHex = (value: string | null | undefined): value is string =>
    typeof value === "string" && accentHexPattern.test(value);

/** `#RRGGBB` minuscolo, anche da un valore scritto senza `#` o in maiuscolo; `null` se non è un colore. */
export const normalizeHex = (value: string): string | null => {
    const withHash = value.trim().startsWith("#") ? value.trim() : `#${value.trim()}`;

    return accentHexPattern.test(withHash) ? withHash.toLowerCase() : null;
};

type Rgb = [number, number, number];

const toRgb = (hex: string): Rgb => [
    Number.parseInt(hex.slice(1, 3), 16),
    Number.parseInt(hex.slice(3, 5), 16),
    Number.parseInt(hex.slice(5, 7), 16),
];

const toHex = (rgb: Rgb) => `#${rgb.map((channel) => Math.round(channel).toString(16).padStart(2, "0")).join("")}`;

/** Luminanza relativa WCAG 2.x, da 0 (nero) a 1 (bianco). */
export const relativeLuminance = (hex: string): number => {
    const [red, green, blue] = toRgb(hex).map((channel) => {
        const value = channel / 255;

        return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    }) as Rgb;

    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

/** Rapporto di contrasto WCAG fra due colori, da 1 a 21. */
export const contrastRatio = (first: string, second: string): number => {
    const a = relativeLuminance(first);
    const b = relativeLuminance(second);

    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
};

/** "5,2:1": una cifra decimale, con la virgola. Arrotonda per difetto: 4,49 non diventa 4,5. */
export const formatRatio = (ratio: number): string =>
    `${(Math.floor(ratio * 10 + 1e-9) / 10).toFixed(1).replace(".", ",")}:1`;

/** Il testo da mettere su `hex`: il bianco o il quasi nero, quello che contrasta di più. */
export const pickForeground = (hex: string): string =>
    contrastRatio(hex, whiteHex) >= contrastRatio(hex, nearBlackHex) ? whiteHex : nearBlackHex;

/** Mescola `hex` con `target` (0 = invariato, 1 = `target`), nello spazio sRGB: la tinta resta riconoscibile. */
const mixWith = (hex: string, target: string, amount: number): string => {
    const from = toRgb(hex);
    const to = toRgb(target);

    return toHex(from.map((channel, index) => channel + (to[index] - channel) * amount) as Rgb);
};

/**
 * Il colore più vicino a `hex` che regge `minimum` contro `background`, schiarendolo o scurendolo
 * (`target`) a piccoli passi. `hex` stesso se già regge.
 */
const nudgeUntil = (hex: string, background: string, target: string, minimum: number): string => {
    for (let step = 0; step <= 100; step += 1) {
        const candidate = step === 0 ? hex : mixWith(hex, target, step / 100);

        if (contrastRatio(candidate, background) >= minimum) {
            return candidate;
        }
    }

    return target;
};

const passesChecks = (hex: string) =>
    contrastRatio(hex, pickForeground(hex)) >= minTextContrast &&
    contrastRatio(hex, lightBackgroundHex) >= minUiContrast;

/**
 * Il colore più vicino a `hex` che passa le verifiche: si prova a scurirlo e a schiarirlo a piccoli
 * passi e vince il primo che regge (a parità, la versione più scura, che è anche quella che sta
 * meglio sullo sfondo chiaro). Mescolare con nero o bianco mantiene la tinta riconoscibile.
 */
const suggestPassingColor = (hex: string): string | null => {
    for (let step = 1; step <= 100; step += 1) {
        for (const target of ["#000000", whiteHex]) {
            const candidate = mixWith(hex, target, step / 100);

            if (passesChecks(candidate)) {
                return candidate;
            }
        }
    }

    return null;
};

export type AccentAnalysis = {
    hex: string;
    /** Colore del testo sui pulsanti in tema chiaro. */
    foreground: string;
    /** Contrasto fra `hex` e `foreground`. */
    buttonRatio: number;
    /** Contrasto fra `hex` e lo sfondo pagina chiaro. */
    lightRatio: number;
    /** Contrasto fra `hex` e lo sfondo pagina scuro, prima di qualunque correzione. */
    darkRatio: number;
    /** Il colore usato in tema scuro: `hex`, o una variante più chiara se sullo scuro non si vedrebbe. */
    darkHex: string;
    darkForeground: string;
    darkButtonRatio: number;
    /** Contrasto della variante scura sullo sfondo scuro. */
    darkVariantRatio: number;
    /** La variante scura non è `hex`: è stata schiarita automaticamente. */
    darkAdjusted: boolean;
    buttonOk: boolean;
    lightOk: boolean;
    /** Si può salvare: testo dei pulsanti leggibile e colore visibile sullo sfondo chiaro. */
    ok: boolean;
    /** Un colore vicino che passa tutte le soglie, se `hex` non le passa. */
    suggestion: string | null;
};

/**
 * Valuta un colore principale. Il testo sui pulsanti si sceglie da solo fra bianco e quasi nero:
 * i colori a metà scala (grigi e tinte medie, luminanza intorno a 0,18) non arrivano a 4,5:1 né
 * con l'uno né con l'altro, e lì la verifica blocca. L'altro caso che blocca è il colore troppo
 * chiaro sullo sfondo chiaro (pulsanti che non si staccano dalla pagina).
 *
 * In tema scuro un colore troppo scuro per lo sfondo viene schiarito da solo; quello chiaro resta.
 */
export const analyzeAccent = (hex: string): AccentAnalysis => {
    const foreground = pickForeground(hex);
    const buttonRatio = contrastRatio(hex, foreground);
    const lightRatio = contrastRatio(hex, lightBackgroundHex);
    const darkRatio = contrastRatio(hex, darkBackgroundHex);

    const darkHex = nudgeUntil(hex, darkBackgroundHex, whiteHex, minUiContrast);
    const darkForeground = pickForeground(darkHex);

    const buttonOk = buttonRatio >= minTextContrast;
    const lightOk = lightRatio >= minUiContrast;
    const ok = buttonOk && lightOk;

    const suggestion = ok ? null : suggestPassingColor(hex);

    return {
        hex,
        foreground,
        buttonRatio,
        lightRatio,
        darkRatio,
        darkHex,
        darkForeground,
        darkButtonRatio: contrastRatio(darkHex, darkForeground),
        darkVariantRatio: contrastRatio(darkHex, darkBackgroundHex),
        darkAdjusted: darkHex !== hex,
        buttonOk,
        lightOk,
        ok,
        suggestion,
    };
};

/** Giudizio a parole di un rapporto, per testo (4,5:1) o per elementi dell'interfaccia (3:1). */
export const describeRatio = (ratio: number, minimum: number): "buono" | "sufficiente" | "insufficiente" => {
    if (ratio < minimum) {
        return "insufficiente";
    }

    return ratio >= minimum * 1.5 ? "buono" : "sufficiente";
};
