import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { ThemeProvider } from "@/components/theme-provider";
import ThemeSettingsSection from "./themeSettingsSection";

/**
 * Le scelte di questa sezione vivono in due posti: localStorage, perché sopravvivano al
 * ricaricamento, e l'elemento radice del documento (variabili CSS e attributi), perché
 * cambino l'aspetto subito. I test guardano entrambi, non lo stato interno del componente.
 */
const root = document.documentElement;

const renderSection = () =>
    render(
        <ThemeProvider>
            <ThemeSettingsSection />
        </ThemeProvider>
    );

/**
 * La voce di una scelta: ogni scelta è un gruppo di radio (`SegmentedControl`, o i pallini del
 * colore principale) con il nome della riga. Etichette come "Normale" compaiono in più gruppi.
 */
const option = (group: string, label: string) =>
    within(screen.getByRole("radiogroup", { name: group })).getByRole("radio", { name: label });

/** La voce attiva è l'unica con `aria-checked`. */
const isHighlighted = (radio: HTMLElement) => radio.getAttribute("aria-checked") === "true";

beforeEach(() => {
    localStorage.clear();
    root.removeAttribute("style");
    root.removeAttribute("class");
    root.removeAttribute("data-table-row-intensity");
    root.removeAttribute("data-table-density");
    root.removeAttribute("data-font-size");
    root.removeAttribute("data-motion");
    root.removeAttribute("data-accent");
});

describe("ThemeSettingsSection", () => {
    it("parte dai valori predefiniti quando non c'è niente di salvato", () => {
        renderSection();

        expect(isHighlighted(option("Modalità", "Sistema"))).toBe(true);
        expect(isHighlighted(option("Colore principale", "Predefinito"))).toBe(true);
        expect(isHighlighted(option("Angoli", "Normale"))).toBe(true);
        expect(isHighlighted(option("Colore delle righe", "Cella ID"))).toBe(true);
        expect(isHighlighted(option("Densità", "Normale"))).toBe(true);
        expect(isHighlighted(option("Dimensione testo", "Medio"))).toBe(true);
        expect(isHighlighted(option("Animazioni", "Presenti"))).toBe(true);
    });

    it("la scelta delle animazioni va sull'attributo data-motion e nello storage", async () => {
        renderSection();

        await userEvent.click(option("Animazioni", "Assenti"));
        expect(root.getAttribute("data-motion")).toBe("off");
        expect(localStorage.getItem("easylab-web-motion")).toBe("off");

        await userEvent.click(option("Animazioni", "Sistema"));
        expect(root.getAttribute("data-motion")).toBe("system");
        expect(localStorage.getItem("easylab-web-motion")).toBe("system");

        await userEvent.click(option("Animazioni", "Presenti"));
        expect(root.getAttribute("data-motion")).toBe("on");
        expect(localStorage.getItem("easylab-web-motion")).toBeNull();
    });

    it("riapre con le scelte salvate evidenziate", () => {
        localStorage.setItem("vite-ui-theme", "dark");
        localStorage.setItem("easylab-web-theme-accent", "forest");
        localStorage.setItem("easylab-web-corner-radius", "round");
        localStorage.setItem("easylab-web-table-row-intensity", "soft");
        localStorage.setItem("easylab-web-table-density", "compact");
        localStorage.setItem("easylab-web-font-size", "lg");
        localStorage.setItem("easylab-web-motion", "off");

        renderSection();

        expect(isHighlighted(option("Modalità", "Scuro"))).toBe(true);
        expect(isHighlighted(option("Colore principale", "Bosco"))).toBe(true);
        expect(isHighlighted(option("Colore principale", "Predefinito"))).toBe(false);
        expect(isHighlighted(option("Angoli", "Arrotondato"))).toBe(true);
        expect(isHighlighted(option("Colore delle righe", "Tenue"))).toBe(true);
        expect(isHighlighted(option("Densità", "Compatta"))).toBe(true);
        expect(isHighlighted(option("Dimensione testo", "Grande"))).toBe(true);
        expect(isHighlighted(option("Animazioni", "Assenti"))).toBe(true);
        expect(root.style.getPropertyValue("--primary")).toBe("#2F855A");
    });

    it("la modalità scura si applica subito e resta salvata", async () => {
        renderSection();

        await userEvent.click(option("Modalità", "Scuro"));

        expect(root.classList.contains("dark")).toBe(true);
        expect(localStorage.getItem("vite-ui-theme")).toBe("dark");
        expect(isHighlighted(option("Modalità", "Scuro"))).toBe(true);
        expect(isHighlighted(option("Modalità", "Sistema"))).toBe(false);
    });

    it('con "Sistema" segue il sistema operativo', async () => {
        localStorage.setItem("vite-ui-theme", "dark");
        renderSection();

        await userEvent.click(option("Modalità", "Sistema"));

        // Lo stub di matchMedia in setup.ts risponde "non scuro".
        expect(root.classList.contains("light")).toBe(true);
        expect(root.classList.contains("dark")).toBe(false);
    });

    it("un colore principale scrive le variabili CSS e si salva; il predefinito le toglie", async () => {
        renderSection();

        await userEvent.click(option("Colore principale", "Mattone"));

        expect(root.style.getPropertyValue("--primary")).toBe("#B34432");
        expect(root.style.getPropertyValue("--sidebar-primary")).toBe("#B34432");
        expect(localStorage.getItem("easylab-web-theme-accent")).toBe("brick");

        await userEvent.click(option("Colore principale", "Predefinito"));

        expect(root.style.getPropertyValue("--primary")).toBe("");
        expect(localStorage.getItem("easylab-web-theme-accent")).toBeNull();
    });

    it("il raggio degli angoli cambia la variabile --radius", async () => {
        renderSection();

        await userEvent.click(option("Angoli", "Squadrato"));
        expect(root.style.getPropertyValue("--radius")).toBe("0.125rem");
        expect(localStorage.getItem("easylab-web-corner-radius")).toBe("square");

        await userEvent.click(option("Angoli", "Normale"));
        expect(root.style.getPropertyValue("--radius")).toBe("");
        expect(localStorage.getItem("easylab-web-corner-radius")).toBeNull();
    });

    it("l'intensità delle righe marca la radice e l'anteprima mostra i sei colori", async () => {
        renderSection();

        await userEvent.click(option("Colore delle righe", "Intensa"));

        expect(root.getAttribute("data-table-row-intensity")).toBe("strong");
        expect(localStorage.getItem("easylab-web-table-row-intensity")).toBe("strong");
        const previewRows = within(screen.getByRole("table", { name: "Anteprima delle righe" })).getAllByRole("row");
        expect(previewRows.map((row) => row.getAttribute("data-status-color"))).toEqual([
            "red",
            "blue",
            "yellow",
            "green",
            "grey",
            "violet",
        ]);
        // La prima cella porta `data-status-cell`: con "Celle ID" (di serie) è lei a colorarsi.
        expect(previewRows.every((row) => row.firstElementChild?.hasAttribute("data-status-cell"))).toBe(true);
    });

    it("densità e dimensione del testo passano da attributi sulla radice", async () => {
        renderSection();

        await userEvent.click(option("Densità", "Comoda"));
        await userEvent.click(option("Dimensione testo", "Piccolo"));

        expect(root.getAttribute("data-table-density")).toBe("comfortable");
        expect(root.getAttribute("data-font-size")).toBe("sm");
        expect(localStorage.getItem("easylab-web-table-density")).toBe("comfortable");
        expect(localStorage.getItem("easylab-web-font-size")).toBe("sm");

        await userEvent.click(option("Densità", "Normale"));
        await userEvent.click(option("Dimensione testo", "Medio"));

        expect(root.hasAttribute("data-table-density")).toBe(false);
        expect(root.hasAttribute("data-font-size")).toBe(false);
    });

    it('"Ripristina predefiniti" azzera le cinque personalizzazioni ma non la modalità', async () => {
        localStorage.setItem("vite-ui-theme", "dark");
        renderSection();

        await userEvent.click(option("Colore principale", "Mattone"));
        await userEvent.click(option("Angoli", "Squadrato"));
        await userEvent.click(option("Colore delle righe", "Intensa"));
        await userEvent.click(option("Densità", "Comoda"));
        await userEvent.click(option("Dimensione testo", "Piccolo"));

        await userEvent.click(screen.getByRole("button", { name: "Ripristina predefiniti" }));

        expect(isHighlighted(option("Colore principale", "Predefinito"))).toBe(true);
        expect(isHighlighted(option("Angoli", "Normale"))).toBe(true);
        expect(isHighlighted(option("Colore delle righe", "Cella ID"))).toBe(true);
        expect(isHighlighted(option("Densità", "Normale"))).toBe(true);
        expect(isHighlighted(option("Dimensione testo", "Medio"))).toBe(true);
        expect(localStorage.getItem("easylab-web-theme-accent")).toBeNull();
        expect(localStorage.getItem("easylab-web-corner-radius")).toBeNull();
        expect(localStorage.getItem("easylab-web-table-row-intensity")).toBeNull();
        expect(localStorage.getItem("easylab-web-table-density")).toBeNull();
        expect(localStorage.getItem("easylab-web-font-size")).toBeNull();

        // La modalità è una scelta a sé: il reset dell'aspetto non la tocca.
        expect(isHighlighted(option("Modalità", "Scuro"))).toBe(true);
        expect(localStorage.getItem("vite-ui-theme")).toBe("dark");
    });

    it("le scorciatoie da tastiera si spengono e si riaccendono dalla casella", async () => {
        renderSection();
        const checkbox = screen.getByRole("checkbox", { name: "Attiva le scorciatoie a un tasto" });
        expect(checkbox).toBeChecked();

        await userEvent.click(checkbox);
        expect(checkbox).not.toBeChecked();
        expect(localStorage.getItem("easylab-web-keyboard-shortcuts")).toBe("off");

        await userEvent.click(checkbox);
        expect(checkbox).toBeChecked();
        expect(localStorage.getItem("easylab-web-keyboard-shortcuts")).toBeNull();
    });

    it("riapre con le scorciatoie spente se erano state spente", () => {
        localStorage.setItem("easylab-web-keyboard-shortcuts", "off");
        renderSection();

        expect(screen.getByRole("checkbox", { name: "Attiva le scorciatoie a un tasto" })).not.toBeChecked();
    });
});

describe("colore principale personalizzato", () => {
    const customRadio = () => option("Colore principale", "Personalizzato");
    const hexField = () => screen.getByLabelText("Codice colore esadecimale");
    const verdicts = () => screen.getByRole("list", { name: "Verifica del contrasto" }).textContent;

    const typeHex = async (value: string) => {
        await userEvent.clear(hexField());
        await userEvent.type(hexField(), value);
    };

    it("scegliendo Personalizzato appare il pannello e il colore resta quello di prima", async () => {
        renderSection();

        expect(screen.queryByTestId("custom-accent-panel")).toBeNull();
        await userEvent.click(customRadio());

        expect(isHighlighted(customRadio())).toBe(true);
        expect(screen.getByTestId("custom-accent-panel")).toBeTruthy();
        expect(localStorage.getItem("easylab-web-theme-accent")).toBe("custom");
        expect(localStorage.getItem("easylab-web-theme-accent-custom")).toBe("#2a75b9");
        expect(root.getAttribute("data-accent")).toBe("custom");
    });

    it("un colore valido si salva e si applica, con il testo bianco o scuro scelto da solo", async () => {
        renderSection();
        await userEvent.click(customRadio());
        await typeHex("#b34432");

        // Il colore arriva all'app poco dopo (al massimo uno ogni 50 ms mentre si trascina).
        await waitFor(() => expect(localStorage.getItem("easylab-web-theme-accent-custom")).toBe("#b34432"));
        expect(root.style.getPropertyValue("--custom-primary")).toBe("#b34432");
        expect(root.style.getPropertyValue("--custom-primary-foreground")).toBe("#ffffff");
        expect(verdicts()).toMatch(/Testo sui pulsanti: contrasto \d+,\d:1 — (buono|sufficiente)/);
    });

    it("un colore che non passa non si salva e offre quello suggerito", async () => {
        renderSection();
        await userEvent.click(customRadio());
        await typeHex("#ffee88");

        expect(localStorage.getItem("easylab-web-theme-accent-custom")).toBe("#2a75b9");
        expect(verdicts()).toMatch(/insufficiente/);

        await userEvent.click(screen.getByRole("button", { name: "Usa colore suggerito" }));

        await waitFor(() => expect(localStorage.getItem("easylab-web-theme-accent-custom")).not.toBe("#2a75b9"));
        const saved = localStorage.getItem("easylab-web-theme-accent-custom");
        expect(saved).toMatch(/^#[0-9a-f]{6}$/);
        expect(saved).not.toBe("#ffee88");
        expect(root.style.getPropertyValue("--custom-primary")).toBe(saved);
    });

    it("un codice incompleto non cambia nulla e segnala l'errore", async () => {
        renderSection();
        await userEvent.click(customRadio());
        await typeHex("#12");

        expect(screen.getByRole("alert").textContent).toMatch(/sei cifre/);
        expect(localStorage.getItem("easylab-web-theme-accent-custom")).toBe("#2a75b9");
    });

    it("Ripristina predefiniti toglie il colore personalizzato", async () => {
        renderSection();
        await userEvent.click(customRadio());
        await userEvent.click(screen.getByRole("button", { name: /Ripristina predefiniti/ }));

        expect(isHighlighted(option("Colore principale", "Predefinito"))).toBe(true);
        expect(localStorage.getItem("easylab-web-theme-accent-custom")).toBeNull();
        expect(root.hasAttribute("data-accent")).toBe(false);
        expect(screen.queryByTestId("custom-accent-panel")).toBeNull();
    });
});
