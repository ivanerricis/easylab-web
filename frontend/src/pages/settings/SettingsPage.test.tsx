import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Le sezioni hanno i loro test: qui ciascuna è un titolo, per vedere quale compare.
vi.mock("@/components/settings/themeSettingsSection", () => ({ default: () => <h2>Sezione tema</h2> }));
vi.mock("@/components/settings/keyboardSettingsSection", () => ({ default: () => <h2>Sezione tastiera</h2> }));
vi.mock("@/components/settings/statusSettingsSection", () => ({ default: () => <h2>Sezione stati</h2> }));
vi.mock("@/components/settings/securitySettingsSection", () => ({ default: () => <h2>Sezione sicurezza</h2> }));
vi.mock("@/components/settings/usersSettingsSection", () => ({ default: () => <h2>Sezione utenti</h2> }));
// Azienda segnala le modifiche non salvate come il pannello vero: qui con un pulsante.
vi.mock("@/components/settings/companySettingsPanel", () => ({
    default: ({ onDirtyChange }: { onDirtyChange?: (isDirty: boolean) => void }) => (
        <>
            <h2>Sezione azienda</h2>
            <button type="button" onClick={() => onDirtyChange?.(true)}>
                Scrivi nel modulo
            </button>
        </>
    ),
}));
vi.mock("@/components/settings/emailSettingsPanel", () => ({ default: () => <h2>Sezione email</h2> }));
vi.mock("@/components/settings/exportSettingsSection", () => ({ default: () => <h2>Sezione esportazione</h2> }));
vi.mock("@/components/settings/backupSettingsPanel", () => ({ default: () => <h2>Sezione backup</h2> }));
vi.mock("@/components/settings/systemSettingsPanel", () => ({ default: () => <h2>Sezione sistema</h2> }));
vi.mock("@/components/settings/updateSettingsPanel", () => ({ default: () => <h2>Sezione aggiornamenti</h2> }));
vi.mock("@/components/settings/logsSettingsPanel", () => ({ default: () => <h2>Sezione log</h2> }));

// Le etichette di stato del menu (`useSettingsSectionBadges`): di serie nessuna.
const badgeApi = vi.hoisted(() => ({
    getBackupSettings: vi.fn(),
    getSystemStatus: vi.fn(),
    getUpdateInfo: vi.fn(),
}));
vi.mock("@/lib/api/settings", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/api/settings")>()),
    getBackupSettings: badgeApi.getBackupSettings,
    getSystemStatus: badgeApi.getSystemStatus,
}));
vi.mock("@/lib/api/system", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/api/system")>()),
    getUpdateInfo: badgeApi.getUpdateInfo,
}));

import { Link } from "react-router-dom";
import { AuthProviderContext, initialAuthProviderState } from "@/components/auth-provider-context";
import SettingsPage from "./SettingsPage";
import type { UserDto } from "@/lib/api";
import { currentLocation } from "@/test/currentLocation";
import { LocationProbe } from "@/test/locationProbe";
import { renderWithProviders } from "@/test/render";

const user: UserDto = {
    id: 2,
    username: "luigi",
    createdAt: "2026-01-01T00:00:00.000Z",
    mustChangePassword: false,
    active: true,
    isAdmin: false,
    twoFactorEnabled: false,
    twoFactorSetupRequired: false,
    collaboratorId: null,
};

const renderPage = (route: string, currentUser: UserDto) =>
    renderWithProviders(
        <AuthProviderContext.Provider value={{ ...initialAuthProviderState, isLoading: false, user: currentUser }}>
            <SettingsPage />
            {/* Al posto di una voce della barra laterale dell'app, che sta in MainLayout. */}
            <Link to="/reports">Report</Link>
            <LocationProbe />
        </AuthProviderContext.Provider>,
        { route }
    );

/** I pulsanti della barra laterale; sotto `xl` c'è l'elenco di link, nascosto dal CSS da `xl` in su. */
const sectionButtons = () =>
    within(screen.getByRole("navigation", { name: "Sezioni delle impostazioni" }))
        .getAllByRole("button")
        .map((button) => button.textContent);

describe("SettingsPage", () => {
    beforeEach(() => {
        badgeApi.getBackupSettings.mockResolvedValue({ lastRunStatus: "success" });
        badgeApi.getSystemStatus.mockResolvedValue({ disks: [] });
        badgeApi.getUpdateInfo.mockResolvedValue({ updateAvailable: false, remoteVersion: null });
    });

    it("apre il tema di default", async () => {
        renderPage("/settings", user);

        // `findBy`: le sezioni sono caricate con `lazy`.
        expect(await screen.findByRole("heading", { name: "Sezione tema" })).toBeInTheDocument();
        expect(document.title).toBe("Impostazioni · EasyLab");
    });

    /**
     * Le sezioni sulla macchina (backup, log, SMTP, aggiornamenti...) il backend le riserva
     * all'amministratore: a un altro utente risponderebbero solo 403, quindi non si mostrano.
     */
    it("a chi non è amministratore mostra preferenze, stati, esportazione e aggiornamenti", () => {
        renderPage("/settings", user);

        // L'esportazione CSV c'è per tutti: le rotte `export.csv` non sono riservate
        // all'amministratore, e prima del trasloco in Impostazioni il pulsante stava nelle
        // pagine Clienti e Report, che ogni utente apre.
        // Gli Aggiornamenti ci sono in sola lettura: solo le informazioni, senza i pulsanti, e
        // così gli Stati e colori, che solo l'amministratore cambia.
        expect(sectionButtons()).toEqual([
            "Tema",
            "Tastiera",
            "Elenchi",
            "Sicurezza",
            "Stati e colori",
            "Esportazione",
            "Aggiornamenti",
        ]);
    });

    it("ignora nell'indirizzo una sezione che l'utente non può aprire", async () => {
        renderPage("/settings?section=backup", user);

        expect(await screen.findByRole("heading", { name: "Sezione tema" })).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: "Sezione backup" })).not.toBeInTheDocument();
    });

    it("la sezione Sistema è solo dell'amministratore", async () => {
        renderPage("/settings?section=system", user);

        expect(await screen.findByRole("heading", { name: "Sezione tema" })).toBeInTheDocument();
        expect(sectionButtons()).not.toContain("Sistema");
        expect(screen.queryByRole("heading", { name: "Sezione sistema" })).not.toBeInTheDocument();
    });

    it("apre la sezione Sistema all'amministratore", async () => {
        renderPage("/settings?section=system", { ...user, isAdmin: true });

        expect(await screen.findByRole("heading", { name: "Sezione sistema" })).toBeInTheDocument();
    });

    it("all'amministratore mostra tutte le sezioni e apre quella dell'indirizzo", async () => {
        renderPage("/settings?section=users", { ...user, isAdmin: true });

        expect(sectionButtons()).toEqual([
            "Tema",
            "Tastiera",
            "Elenchi",
            "Sicurezza",
            "Utenti",
            "Stati e colori",
            "Azienda",
            "Email",
            "Esportazione",
            "Backup",
            "Sistema",
            "Aggiornamenti",
            "Log",
        ]);
        expect(await screen.findByRole("heading", { name: "Sezione utenti" })).toBeInTheDocument();
    });

    it("cambia sezione dalla barra laterale", async () => {
        renderPage("/settings", { ...user, isAdmin: true });

        await userEvent.click(screen.getByRole("button", { name: /Log/ }));
        expect(await screen.findByRole("heading", { name: "Sezione log" })).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: /Backup/ }));
        expect(await screen.findByRole("heading", { name: "Sezione backup" })).toBeInTheDocument();
    });

    it("ignora una sezione sconosciuta nell'indirizzo", async () => {
        renderPage("/settings?section=inesistente", { ...user, isAdmin: true });

        expect(await screen.findByRole("heading", { name: "Sezione tema" })).toBeInTheDocument();
    });
});

describe("SettingsPage: modifiche non salvate", () => {
    const admin = { ...user, isAdmin: true };

    const openDirtyCompanySection = async () => {
        renderPage("/settings?section=company", admin);
        await userEvent.click(await screen.findByRole("button", { name: "Scrivi nel modulo" }));
    };

    it("senza modifiche cambia sezione senza chiedere", async () => {
        renderPage("/settings?section=company", admin);
        await screen.findByRole("heading", { name: "Sezione azienda" });

        await userEvent.click(screen.getByRole("button", { name: /Log/ }));

        expect(await screen.findByRole("heading", { name: "Sezione log" })).toBeInTheDocument();
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it('chiede prima di cambiare sezione, e "Continua a modificare" resta dove si è', async () => {
        await openDirtyCompanySection();

        await userEvent.click(screen.getByRole("button", { name: /Log/ }));

        expect(await screen.findByRole("dialog", { name: "Modifiche non salvate" })).toBeInTheDocument();
        // Il focus sul pulsante sicuro: un Invio di troppo non butta via il modulo.
        expect(screen.getByRole("button", { name: "Continua a modificare" })).toHaveFocus();

        await userEvent.click(screen.getByRole("button", { name: "Continua a modificare" }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Sezione azienda" })).toBeInTheDocument();
        expect(currentLocation().params.section).toBe("company");
    });

    it('"Chiudi senza salvare" apre la sezione scelta', async () => {
        await openDirtyCompanySection();

        await userEvent.click(screen.getByRole("button", { name: /Log/ }));
        await userEvent.click(await screen.findByRole("button", { name: "Chiudi senza salvare" }));

        expect(await screen.findByRole("heading", { name: "Sezione log" })).toBeInTheDocument();
        expect(currentLocation().params.section).toBe("logs");
    });

    /** Le voci della barra laterale dell'app sono link: anche lasciare Impostazioni chiede. */
    it("chiede anche prima di seguire un link verso un'altra pagina", async () => {
        await openDirtyCompanySection();

        await userEvent.click(screen.getByRole("link", { name: "Report" }));

        expect(await screen.findByRole("dialog", { name: "Modifiche non salvate" })).toBeInTheDocument();
        expect(currentLocation().pathname).toBe("/settings");

        await userEvent.click(screen.getByRole("button", { name: "Chiudi senza salvare" }));

        expect(currentLocation().pathname).toBe("/reports");
    });

    it("un link senza modifiche in sospeso non chiede niente", async () => {
        renderPage("/settings?section=company", admin);
        await screen.findByRole("heading", { name: "Sezione azienda" });

        await userEvent.click(screen.getByRole("link", { name: "Report" }));

        expect(currentLocation().pathname).toBe("/reports");
        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("chiudere la scheda con modifiche in sospeso fa chiedere al browser", async () => {
        renderPage("/settings?section=company", admin);
        await screen.findByRole("heading", { name: "Sezione azienda" });

        const cleanEvent = new Event("beforeunload", { cancelable: true });
        fireEvent(window, cleanEvent);
        expect(cleanEvent.defaultPrevented).toBe(false);

        await userEvent.click(screen.getByRole("button", { name: "Scrivi nel modulo" }));

        const dirtyEvent = new Event("beforeunload", { cancelable: true });
        fireEvent(window, dirtyEvent);
        expect(dirtyEvent.defaultPrevented).toBe(true);
    });

    /** Sotto `xl` il menu laterale è nascosto dal CSS: al suo posto, senza sezione, c'è l'elenco. */
    const sectionList = () => within(screen.getByRole("navigation", { name: "Elenco delle impostazioni" }));

    it("senza sezione nell'indirizzo mostra l'elenco delle sezioni con la descrizione", async () => {
        renderPage("/settings", admin);

        expect(sectionList().getByRole("link", { name: /Backup.*Dump, archivio e ripristino/ })).toBeInTheDocument();
        expect(sectionList().getAllByRole("link")).toHaveLength(13);
        expect(screen.queryByRole("button", { name: "Impostazioni" })).not.toBeInTheDocument();
    });

    it("un tocco nell'elenco apre la sezione, la freccia torna all'elenco", async () => {
        renderPage("/settings", admin);

        await userEvent.click(sectionList().getByRole("link", { name: /Log/ }));

        expect(await screen.findByRole("heading", { name: "Sezione log" })).toBeInTheDocument();
        expect(currentLocation().params.section).toBe("logs");
        expect(screen.queryByRole("navigation", { name: "Elenco delle impostazioni" })).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Impostazioni" }));

        expect(currentLocation().params.section).toBeUndefined();
        expect(sectionList().getAllByRole("link")).toHaveLength(13);
    });

    it("con modifiche in sospeso la freccia chiede prima di tornare all'elenco", async () => {
        await openDirtyCompanySection();

        await userEvent.click(screen.getByRole("button", { name: "Impostazioni" }));

        expect(await screen.findByRole("dialog", { name: "Modifiche non salvate" })).toBeInTheDocument();
        expect(currentLocation().params.section).toBe("company");

        await userEvent.click(screen.getByRole("button", { name: "Chiudi senza salvare" }));

        expect(currentLocation().params.section).toBeUndefined();
    });

    it("mostra nel menu backup fallito, disco quasi pieno e versione nuova", async () => {
        badgeApi.getBackupSettings.mockResolvedValue({ lastRunStatus: "failed" });
        badgeApi.getSystemStatus.mockResolvedValue({
            disks: [
                { key: "data", low: true, usedBytes: 92, totalBytes: 100 },
                { key: "backups", low: false, usedBytes: 10, totalBytes: 100 },
            ],
        });
        badgeApi.getUpdateInfo.mockResolvedValue({ updateAvailable: true, remoteVersion: "v1.3.3" });
        renderPage("/settings?section=theme", admin);

        const menu = within(screen.getByRole("navigation", { name: "Sezioni delle impostazioni" }));
        expect(await menu.findByRole("button", { name: /Backup.*Fallito/ })).toBeInTheDocument();
        expect(menu.getByRole("button", { name: /Sistema.*Disco 92%/ })).toBeInTheDocument();
        expect(menu.getByRole("button", { name: /Aggiornamenti.*v1\.3\.3/ })).toBeInTheDocument();
    });

    it("a chi non è amministratore non chiede lo stato di backup e disco", async () => {
        renderPage("/settings", user);
        await screen.findByRole("heading", { name: "Sezione tema" });

        expect(badgeApi.getUpdateInfo).toHaveBeenCalled();
        expect(badgeApi.getBackupSettings).not.toHaveBeenCalled();
        expect(badgeApi.getSystemStatus).not.toHaveBeenCalled();
    });

    /** La ricerca sta in cima al menu laterale e all'elenco su telefono: qui quella del menu. */
    const sideSearch = () =>
        within(screen.getByRole("navigation", { name: "Sezioni delle impostazioni" })).getByRole("combobox", {
            name: "Cerca nelle impostazioni",
        });

    it("la ricerca trova un'impostazione e ne apre la sezione", async () => {
        renderPage("/settings?section=theme", admin);
        await screen.findByRole("heading", { name: "Sezione tema" });

        await userEvent.type(sideSearch(), "smtp");
        const menu = within(screen.getByRole("navigation", { name: "Sezioni delle impostazioni" }));
        // Con una ricerca in corso le voci del menu lasciano il posto ai risultati.
        expect(menu.queryByRole("button", { name: /^Log/ })).not.toBeInTheDocument();
        await userEvent.click(menu.getByRole("option", { name: /Server SMTP/ }));

        expect(await screen.findByRole("heading", { name: "Sezione email" })).toBeInTheDocument();
        expect(currentLocation().params.section).toBe("email");
        expect(sideSearch()).toHaveValue("");
    });

    it("la ricerca ignora gli accenti e Invio apre il primo risultato", async () => {
        renderPage("/settings?section=company", admin);
        await screen.findByRole("heading", { name: "Sezione azienda" });

        await userEvent.type(sideSearch(), "densita{Enter}");

        expect(await screen.findByRole("heading", { name: "Sezione tema" })).toBeInTheDocument();
    });

    it("la ricerca annuncia quanti risultati ha trovato", async () => {
        renderPage("/settings?section=theme", admin);
        await screen.findByRole("heading", { name: "Sezione tema" });
        const menu = within(screen.getByRole("navigation", { name: "Sezioni delle impostazioni" }));

        await userEvent.type(sideSearch(), "smtp");
        const options = menu.getAllByRole("option").length;
        await waitFor(() => {
            expect(menu.getByRole("status")).toHaveTextContent(options === 1 ? "1 risultato" : `${options} risultati`);
        });

        await userEvent.clear(sideSearch());
        await userEvent.type(sideSearch(), "zzzzzz");
        await waitFor(() => {
            expect(menu.getByRole("status")).toHaveTextContent("Nessun risultato");
        });
    });

    it("le frecce scorrono i risultati e Invio apre quello attivo", async () => {
        renderPage("/settings?section=theme", admin);
        await screen.findByRole("heading", { name: "Sezione tema" });
        const menu = within(screen.getByRole("navigation", { name: "Sezioni delle impostazioni" }));

        await userEvent.type(sideSearch(), "smtp");
        const options = menu.getAllByRole("option");
        expect(sideSearch()).toHaveAttribute("aria-expanded", "true");
        expect(sideSearch()).not.toHaveAttribute("aria-activedescendant");

        await userEvent.keyboard("{ArrowDown}");
        expect(sideSearch()).toHaveAttribute("aria-activedescendant", options[0].id);
        expect(options[0]).toHaveAttribute("aria-selected", "true");

        // Freccia su dalla prima voce riparte dall'ultima.
        await userEvent.keyboard("{ArrowUp}");
        expect(sideSearch()).toHaveAttribute("aria-activedescendant", options[options.length - 1].id);

        await userEvent.keyboard("{ArrowDown}{Enter}");
        expect(await screen.findByRole("heading", { name: "Sezione email" })).toBeInTheDocument();
        expect(sideSearch()).toHaveValue("");
    });

    it("a chi non è amministratore la ricerca non mostra le sezioni che non può aprire", async () => {
        renderPage("/settings?section=theme", user);
        await screen.findByRole("heading", { name: "Sezione tema" });

        await userEvent.type(sideSearch(), "smtp");

        expect(screen.getAllByText("Nessuna impostazione trovata.").length).toBeGreaterThan(0);
    });
});
