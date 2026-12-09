import { beforeEach, describe, expect, it } from "vitest";
import {
    allTableRowsPageSize,
    applyPreference,
    applyStoredAppearance,
    getStoredColumnOrder,
    getStoredCustomAccent,
    getStoredKeyboardShortcutsEnabled,
    getStoredPreference,
    getStoredTableColumnWidths,
    getStoredTableRowsPerPage,
    setStoredColumnOrder,
    setStoredCustomAccent,
    setStoredKeyboardShortcutsEnabled,
    setStoredPreference,
    setStoredTableColumnWidths,
    setStoredTableRowsPerPage,
    themeAccentPresets,
} from "./theme";

beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute("style");
    document.documentElement.removeAttribute("data-table-density");
    document.documentElement.removeAttribute("data-font-size");
    document.documentElement.removeAttribute("data-motion");
    document.documentElement.removeAttribute("data-table-row-intensity");
});

describe("preferenze di tema salvate", () => {
    /**
     * Le chiavi arrivano da localStorage, che è modificabile a mano e sopravvive agli
     * aggiornamenti: un valore non più valido (una preferenza rimossa in una versione
     * successiva) non deve propagarsi come chiave sconosciuta al resto dell'app.
     */
    it("ignora un valore salvato che non corrisponde a nessun preset", () => {
        localStorage.setItem("easylab-web-theme-accent", "preset-inesistente");

        expect(getStoredPreference("accent")).toBeNull();
    });

    it("restituisce il preset salvato quando è valido", () => {
        setStoredPreference("accent", "ocean");

        expect(getStoredPreference("accent")).toBe("ocean");
    });

    /**
     * "default" non viene scritto: l'assenza della chiave È il default. Salvarlo
     * significherebbe congelare l'aspetto attuale anche se il default cambia.
     */
    it("non salva il valore predefinito", () => {
        setStoredPreference("accent", "ocean");
        setStoredPreference("accent", "default");

        expect(localStorage.getItem("easylab-web-theme-accent")).toBeNull();
        expect(getStoredPreference("accent")).toBeNull();
    });

    it("rimuove la chiave quando il preset viene azzerato", () => {
        setStoredPreference("accent", "forest");
        setStoredPreference("accent", null);

        expect(getStoredPreference("accent")).toBeNull();
    });

    it("righe per pagina: default a 10 e valori non validi scartati", () => {
        expect(getStoredTableRowsPerPage("interventions")).toBe(10);

        localStorage.setItem("easylab-web-table-rows-per-page:interventions", "999");
        expect(getStoredTableRowsPerPage("interventions")).toBe(10);

        setStoredTableRowsPerPage("interventions", 50);
        expect(getStoredTableRowsPerPage("interventions")).toBe(50);

        setStoredTableRowsPerPage("interventions", 10);
        expect(getStoredTableRowsPerPage("interventions")).toBe(10);
    });

    it("righe per pagina: il default della tabella vale finché non se ne sceglie un altro", () => {
        localStorage.setItem("easylab-web-table-rows-per-page", "20");
        expect(getStoredTableRowsPerPage("purchases", allTableRowsPageSize)).toBe(allTableRowsPageSize);

        setStoredTableRowsPerPage("purchases", 50);
        expect(getStoredTableRowsPerPage("purchases", allTableRowsPageSize)).toBe(50);
    });

    it("righe per pagina: ogni tabella ha il suo valore", () => {
        setStoredTableRowsPerPage("interventions", 50);

        expect(getStoredTableRowsPerPage("interventions")).toBe(50);
        expect(getStoredTableRowsPerPage("devices")).toBe(10);
    });

    it("righe per pagina: si eredita la vecchia chiave globale finché la tabella non ha un valore suo", () => {
        localStorage.setItem("easylab-web-table-rows-per-page", "20");

        expect(getStoredTableRowsPerPage("interventions")).toBe(20);

        setStoredTableRowsPerPage("interventions", 10);

        expect(getStoredTableRowsPerPage("interventions")).toBe(10);
        expect(getStoredTableRowsPerPage("devices")).toBe(20);
    });

    it("densità e dimensione carattere non valide non vengono restituite", () => {
        localStorage.setItem("easylab-web-table-density", "gigante");
        localStorage.setItem("easylab-web-font-size", "enorme");

        expect(getStoredPreference("density")).toBeNull();
        expect(getStoredPreference("fontSize")).toBeNull();
    });

    it("raggio degli angoli non valido non viene restituito", () => {
        localStorage.setItem("easylab-web-corner-radius", "ovale");

        expect(getStoredPreference("radius")).toBeNull();
    });
});

/**
 * Contrasto secondo WCAG, calcolato dal valore esadecimale del colore.
 *
 * Serve a un test solo, ma è il test che rende sicuro aggiungere un colore nuovo: la scelta
 * si fa a occhio su uno schermo ben calibrato, e a occhio un colore troppo chiaro sotto il
 * testo bianco dei pulsanti sembra semplicemente "acceso".
 */
const relativeLuminance = (hex: string) => {
    const channels = [1, 3, 5]
        .map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)
        .map((value) => (value <= 0.03928 ? value / 12.92 : Math.pow((value + 0.055) / 1.055, 2.4)));

    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const contrastWithWhite = (hex: string) => (1 + 0.05) / (relativeLuminance(hex) + 0.05);

describe("palette dei colori principali", () => {
    it("ogni preset ha chiave, etichetta e colore propri", () => {
        const chiavi = themeAccentPresets.map((preset) => preset.key);
        const etichette = themeAccentPresets.map((preset) => preset.label);
        const colori = themeAccentPresets.map((preset) => preset.primary.toLowerCase());

        expect(new Set(chiavi).size).toBe(chiavi.length);
        expect(new Set(etichette).size).toBe(etichette.length);
        expect(new Set(colori).size).toBe(colori.length);
    });

    it("ogni preset è accettato da localStorage e riletto identico", () => {
        for (const preset of themeAccentPresets) {
            localStorage.clear();
            setStoredPreference("accent", preset.key);

            // Il predefinito è l'unico a non salvare niente: è l'assenza di preferenza.
            expect(getStoredPreference("accent")).toBe(preset.key === "default" ? null : preset.key);
        }
    });

    /**
     * Ogni variabile è confrontata con il campo da cui deve arrivare, non solo con "non
     * vuota": così il test coglie anche un'assegnazione incrociata dentro
     * `applyPreference("accent", …)` (per esempio `--primary` scritta con `primaryForeground`), che a valore
     * non vuoto passerebbe inosservata.
     */
    it("ogni preset scrive tutte e quattro le variabili CSS con i propri valori", () => {
        for (const preset of themeAccentPresets.filter((item) => item.key !== "default")) {
            document.documentElement.removeAttribute("style");
            applyPreference("accent", preset.key);

            const attese: [string, string][] = [
                ["--primary", preset.primary],
                ["--primary-foreground", preset.primaryForeground],
                ["--sidebar-primary", preset.sidebarPrimary],
                ["--sidebar-primary-foreground", preset.sidebarPrimaryForeground],
            ];

            for (const [variabile, atteso] of attese) {
                expect(document.documentElement.style.getPropertyValue(variabile), `${preset.key} ${variabile}`).toBe(
                    atteso
                );
            }
        }
    });

    /**
     * Sul colore principale ci va sopra il testo bianco dei pulsanti, che in quest'app è
     * grande (`text-lg`): la soglia WCAG per testo grande e componenti dell'interfaccia è 3.
     * Qui si tiene 3.5 come margine.
     *
     * Nota: il preset "Ambra" è il più debole della palette (3.64) e non passerebbe la soglia
     * 4.5 richiesta per il testo piccolo. È preesistente e volutamente lasciato com'è —
     * cambiarlo cambierebbe il colore a chi l'ha già scelto.
     */
    it("ogni colore principale regge il testo bianco che ci va sopra", () => {
        for (const preset of themeAccentPresets) {
            expect(contrastWithWhite(preset.primary), `${preset.key} (${preset.primary})`).toBeGreaterThanOrEqual(3.5);
        }
    });
});

describe("applicazione del tema al DOM", () => {
    it("scrive le variabili CSS del preset scelto", () => {
        const ocean = themeAccentPresets.find((preset) => preset.key === "ocean");
        expect(ocean).toBeDefined();

        applyPreference("accent", "ocean");

        const root = document.documentElement;
        expect(root.style.getPropertyValue("--primary")).toBe(ocean!.primary);
    });

    /**
     * Tornare al default deve rimuovere le variabili inline, non riscriverle con i valori
     * del tema chiaro: altrimenti il tema scuro resterebbe con i colori di quello chiaro.
     */
    it("rimuove le variabili CSS tornando al preset predefinito", () => {
        applyPreference("accent", "rose");
        applyPreference("accent", "default");

        const root = document.documentElement;
        expect(root.style.getPropertyValue("--primary")).toBe("");
        expect(root.style.getPropertyValue("--sidebar-primary")).toBe("");
    });

    it("ignora un preset sconosciuto senza toccare il DOM", () => {
        applyPreference("accent", "ocean");
        const before = document.documentElement.style.getPropertyValue("--primary");

        applyPreference("accent", "non-esiste" as never);

        expect(document.documentElement.style.getPropertyValue("--primary")).toBe(before);
    });

    it("densità e dimensione carattere passano da attributi sull'elemento radice", () => {
        applyPreference("density", "compact");
        applyPreference("fontSize", "lg");

        expect(document.documentElement.getAttribute("data-table-density")).toBe("compact");
        expect(document.documentElement.getAttribute("data-font-size")).toBe("lg");

        applyPreference("density", "default");
        applyPreference("fontSize", "default");

        expect(document.documentElement.getAttribute("data-table-density")).toBeNull();
        expect(document.documentElement.getAttribute("data-font-size")).toBeNull();
    });

    it("le animazioni scrivono sempre data-motion: on è il default", () => {
        const root = document.documentElement;

        applyPreference("motion", "off");
        expect(root.getAttribute("data-motion")).toBe("off");

        applyPreference("motion", "system");
        expect(root.getAttribute("data-motion")).toBe("system");

        applyPreference("motion", "default");
        expect(root.getAttribute("data-motion")).toBe("on");

        applyPreference("motion", null);
        expect(root.getAttribute("data-motion")).toBe("on");
    });

    it("le animazioni salvate non valide si ignorano e il default non occupa una voce", () => {
        localStorage.setItem("easylab-web-motion", "forse");
        expect(getStoredPreference("motion")).toBeNull();

        setStoredPreference("motion", "off");
        expect(getStoredPreference("motion")).toBe("off");

        setStoredPreference("motion", "default");
        expect(localStorage.getItem("easylab-web-motion")).toBeNull();
    });

    it("il raggio degli angoli scrive la variabile --radius", () => {
        applyPreference("radius", "round");

        expect(document.documentElement.style.getPropertyValue("--radius")).not.toBe("");
    });

    it("intensità delle righe: attributo sulla radice, tolto tornando al predefinito", () => {
        applyPreference("rowIntensity", "soft");
        expect(document.documentElement.getAttribute("data-table-row-intensity")).toBe("soft");

        applyPreference("rowIntensity", null);
        expect(document.documentElement.hasAttribute("data-table-row-intensity")).toBe(false);
    });

    it("intensità delle righe e raggio: il predefinito non si salva, un valore ignoto non si legge", () => {
        setStoredPreference("rowIntensity", "strong");
        expect(getStoredPreference("rowIntensity")).toBe("strong");

        setStoredPreference("rowIntensity", "default");
        expect(localStorage.getItem("easylab-web-table-row-intensity")).toBeNull();

        localStorage.setItem("easylab-web-table-row-intensity", "fluo");
        expect(getStoredPreference("rowIntensity")).toBeNull();

        setStoredPreference("radius", "square");
        expect(getStoredPreference("radius")).toBe("square");
        setStoredPreference("radius", null);
        expect(localStorage.getItem("easylab-web-corner-radius")).toBeNull();
    });
});

describe("larghezze delle colonne salvate", () => {
    const storageKey = "easylab-web-table-column-widths:report";

    it("salva e rilegge la mappa della tabella, separata da quella delle altre", () => {
        setStoredTableColumnWidths("report", { customer: 240, device: 120 });

        expect(getStoredTableColumnWidths("report")).toEqual({ customer: 240, device: 120 });
        expect(getStoredTableColumnWidths("interventi")).toEqual({});
    });

    it("una mappa vuota toglie la voce invece di salvare {}", () => {
        setStoredTableColumnWidths("report", { customer: 240 });
        setStoredTableColumnWidths("report", {});

        expect(localStorage.getItem(storageKey)).toBeNull();
    });

    /** localStorage si modifica a mano e sopravvive agli aggiornamenti: si tiene solo ciò che ha senso. */
    it.each([
        ["JSON rovinato", "{non json"],
        ["un array", "[240, 120]"],
        ["null", "null"],
        ["un numero", "42"],
    ])("con %s restituisce una mappa vuota", (_label, rawValue) => {
        localStorage.setItem(storageKey, rawValue);

        expect(getStoredTableColumnWidths("report")).toEqual({});
    });

    it("scarta le voci che non sono larghezze plausibili", () => {
        localStorage.setItem(
            storageKey,
            JSON.stringify({ customer: 240, device: "120", notes: -5, zero: 0, id: null, price: 96.5 })
        );

        expect(getStoredTableColumnWidths("report")).toEqual({ customer: 240, price: 96.5 });
    });
});

describe("scorciatoie da tastiera", () => {
    it("sono attive se non c'è una scelta salvata", () => {
        expect(getStoredKeyboardShortcutsEnabled()).toBe(true);
    });

    it("si salva solo lo spegnimento: riaccenderle toglie la voce", () => {
        setStoredKeyboardShortcutsEnabled(false);
        expect(getStoredKeyboardShortcutsEnabled()).toBe(false);
        expect(localStorage.getItem("easylab-web-keyboard-shortcuts")).toBe("off");

        setStoredKeyboardShortcutsEnabled(true);
        expect(getStoredKeyboardShortcutsEnabled()).toBe(true);
        expect(localStorage.getItem("easylab-web-keyboard-shortcuts")).toBeNull();
    });
});

describe("ordine delle colonne salvato", () => {
    it("ricorda l'ordine per tabella", () => {
        setStoredColumnOrder("reports", ["b", "a"], ["a", "b"]);

        expect(getStoredColumnOrder("reports")).toEqual(["b", "a"]);
        expect(getStoredColumnOrder("customers")).toEqual([]);
    });

    it("con l'ordine predefinito o vuoto toglie la chiave", () => {
        setStoredColumnOrder("reports", ["b", "a"], ["a", "b"]);
        setStoredColumnOrder("reports", ["a", "b"], ["a", "b"]);

        expect(localStorage.length).toBe(0);

        setStoredColumnOrder("reports", ["b", "a"], ["a", "b"]);
        setStoredColumnOrder("reports", [], ["a", "b"]);

        expect(localStorage.length).toBe(0);
    });

    it("legge in modo tollerante: contenuto non valido vale nessuna scelta", () => {
        localStorage.setItem("easylab-web-table-column-order:t", "{non json");
        expect(getStoredColumnOrder("t")).toEqual([]);

        localStorage.setItem("easylab-web-table-column-order:t", '{"a":1}');
        expect(getStoredColumnOrder("t")).toEqual([]);

        localStorage.setItem("easylab-web-table-column-order:t", '["a", 3, null, "b"]');
        expect(getStoredColumnOrder("t")).toEqual(["a", "b"]);
    });
});

describe("colore principale personalizzato", () => {
    const root = document.documentElement;

    beforeEach(() => {
        localStorage.clear();
        root.removeAttribute("style");
        root.removeAttribute("data-accent");
    });

    it("scrive le variabili chiaro e scuro e l'attributo che le attiva", () => {
        setStoredCustomAccent("#1A1A40");
        applyPreference("accent", "custom");

        expect(root.getAttribute("data-accent")).toBe("custom");
        expect(root.style.getPropertyValue("--custom-primary")).toBe("#1a1a40");
        expect(root.style.getPropertyValue("--custom-primary-foreground")).toBe("#ffffff");
        // Troppo scuro per lo sfondo scuro: la variante è più chiara.
        expect(root.style.getPropertyValue("--custom-primary-dark")).not.toBe("#1a1a40");
        // --primary resta a index.css (regola su data-accent): niente valore fisso in linea.
        expect(root.style.getPropertyValue("--primary")).toBe("");
    });

    it("senza un colore valido salvato vale il predefinito", () => {
        localStorage.setItem("easylab-web-theme-accent-custom", "rosso");
        applyPreference("accent", "custom");

        expect(root.hasAttribute("data-accent")).toBe(false);
        expect(getStoredCustomAccent()).toBeNull();
    });

    it("passare a una preimpostazione o al predefinito toglie il colore personalizzato", () => {
        setStoredCustomAccent("#1a1a40");
        applyPreference("accent", "custom");
        applyPreference("accent", "ocean");

        expect(root.hasAttribute("data-accent")).toBe(false);
        expect(root.style.getPropertyValue("--custom-primary")).toBe("");
        expect(root.style.getPropertyValue("--primary")).toBe("#0F766E");

        applyPreference("accent", "custom");
        applyPreference("accent", "default");

        expect(root.style.getPropertyValue("--custom-primary")).toBe("");
        expect(root.style.getPropertyValue("--primary")).toBe("");
    });

    it("applyStoredAppearance riapplica il colore personalizzato salvato", () => {
        setStoredPreference("accent", "custom");
        setStoredCustomAccent("#b34432");
        applyStoredAppearance();

        expect(root.style.getPropertyValue("--custom-primary")).toBe("#b34432");
    });

    it("setStoredCustomAccent(null) o un valore non valido toglie la chiave", () => {
        setStoredCustomAccent("#b34432");
        setStoredCustomAccent("non-un-colore");

        expect(localStorage.getItem("easylab-web-theme-accent-custom")).toBeNull();
    });
});
