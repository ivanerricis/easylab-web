import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    getCompanySettings: vi.fn(),
    updateCompanySettings: vi.fn(),
    getLogoStatus: vi.fn(),
    uploadLogo: vi.fn(),
    resetLogo: vi.fn(),
    listLogFiles: vi.fn(),
    listLogEntries: vi.fn(),
    getLogRetention: vi.fn(),
    updateLogRetention: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    const forwarded = Object.fromEntries(
        Object.keys(api).map((name) => [
            name,
            (...args: unknown[]) => (api[name as keyof typeof api] as (...a: unknown[]) => unknown)(...args),
        ])
    );
    return { ...errors, ...forwarded, getLogDownloadUrl: (day: string) => `/logs/${day}/download` };
});

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn() }));

vi.mock("sonner", () => ({ toast }));

import CompanySettingsPanel from "./companySettingsPanel";
import LogsSettingsPanel from "./logsSettingsPanel";
import { PHONE_INVALID_MESSAGE } from "@/lib/phone";
import { renderWithProviders } from "@/test/render";

/**
 * I test che aprono menu e select di Radix con userEvent superano i 5 secondi di default quando
 * girano insieme al resto della suite (da soli ne bastano due): stesso margine degli altri file
 * con dialoghi e select.
 */
vi.setConfig({ testTimeout: 20000 });

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
});

describe("CompanySettingsPanel", () => {
    const company = {
        name: "EasyLab",
        email: "info@easylab.it",
        address: "Via Roma 1",
        phone: "06 123456",
        timeZone: "Europe/Rome",
    };

    beforeEach(() => {
        api.getCompanySettings.mockResolvedValue(company);
        api.getLogoStatus.mockResolvedValue({ hasCustomLogo: false, updatedAt: null });
        api.updateCompanySettings.mockImplementation(async (payload: object) => payload);
    });

    const renderPanel = async () => {
        renderWithProviders(<CompanySettingsPanel />);
        await waitFor(() => {
            expect(screen.getByLabelText(/^Nome/)).toHaveValue("EasyLab");
        });
    };

    it("il nome dell'azienda è obbligatorio", async () => {
        await renderPanel();
        // L'asterisco è parte dell'etichetta, e "(obbligatorio)" la legge lo screen reader.
        const name = screen.getByLabelText("Nome*(obbligatorio)");

        await userEvent.clear(name);
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        // Sotto il campo e non in un toast, con il focus lì: vedi `FormField`.
        expect(name).toHaveAccessibleDescription("Il nome dell'azienda è obbligatorio");
        expect(name).toHaveFocus();
        expect(toast.error).not.toHaveBeenCalled();
        expect(api.updateCompanySettings).not.toHaveBeenCalled();

        await userEvent.type(name, "E");
        expect(name).not.toHaveAccessibleDescription();
    });

    it("il telefono è facoltativo ma, se compilato, deve essere valido", async () => {
        await renderPanel();
        const phone = screen.getByLabelText(/^Telefono/);

        await userEvent.clear(phone);
        await userEvent.type(phone, "06/123456");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(phone).toHaveAccessibleDescription(PHONE_INVALID_MESSAGE);
        expect(phone).toHaveFocus();
        expect(api.updateCompanySettings).not.toHaveBeenCalled();

        await userEvent.clear(phone);
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateCompanySettings).toHaveBeenCalledWith(expect.objectContaining({ phone: "" }));
        });
    });

    it("l'email è facoltativa ma, se compilata, deve essere valida", async () => {
        await renderPanel();
        const email = screen.getByLabelText(/^Email/);

        await userEvent.clear(email);
        await userEvent.type(email, "info@");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        expect(email).toHaveAccessibleDescription("L'email dell'azienda non è valida");
        expect(email).toHaveFocus();
        expect(api.updateCompanySettings).not.toHaveBeenCalled();

        await userEvent.type(email, "easylab.it");
        expect(email).not.toHaveAccessibleDescription();

        await userEvent.clear(email);
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateCompanySettings).toHaveBeenCalledWith(expect.objectContaining({ email: "" }));
        });
    });

    it("se il caricamento fallisce mostra «Riprova» al posto del modulo e non salva i valori di partenza", async () => {
        api.getCompanySettings.mockRejectedValueOnce(new Error("Server irraggiungibile"));
        renderWithProviders(<CompanySettingsPanel />);

        expect(await screen.findByText(/Impossibile caricare i dati dell'azienda/)).toBeInTheDocument();
        expect(screen.queryByLabelText(/^Nome/)).not.toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Salva" })).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Riprova" }));

        await waitFor(() => {
            expect(screen.getByLabelText(/^Nome/)).toHaveValue("EasyLab");
        });
        expect(api.updateCompanySettings).not.toHaveBeenCalled();
    });

    it("salva i dati ripuliti e torna pulito", async () => {
        await renderPanel();
        // "Salva" sta nella barra delle modifiche, che compare solo con qualcosa da salvare.
        expect(screen.queryByRole("button", { name: "Salva" })).not.toBeInTheDocument();

        await userEvent.type(screen.getByLabelText(/^Nome/), "  ");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateCompanySettings).toHaveBeenCalledWith(company);
        });
        await waitFor(() => {
            expect(screen.queryByRole("region", { name: "Modifiche non salvate" })).not.toBeInTheDocument();
        });
    });

    /** La pagina Impostazioni lo usa per chiedere prima di lasciare la sezione. */
    it("segnala alla pagina quando ci sono modifiche non salvate, e quando non ci sono più", async () => {
        const onDirtyChange = vi.fn();
        const { unmount } = renderWithProviders(<CompanySettingsPanel onDirtyChange={onDirtyChange} />);
        await waitFor(() => {
            expect(screen.getByLabelText(/^Nome/)).toHaveValue("EasyLab");
        });
        expect(onDirtyChange).toHaveBeenLastCalledWith(false);

        await userEvent.type(screen.getByLabelText(/^Telefono/), "7");
        expect(onDirtyChange).toHaveBeenLastCalledWith(true);

        await userEvent.click(screen.getByRole("button", { name: "Salva" }));
        await waitFor(() => {
            expect(onDirtyChange).toHaveBeenLastCalledWith(false);
        });

        await userEvent.type(screen.getByLabelText(/^Telefono/), "8");
        expect(onDirtyChange).toHaveBeenLastCalledWith(true);
        unmount();
        expect(onDirtyChange).toHaveBeenLastCalledWith(false);
    });

    it("sceglie il fuso orario da tutto l'elenco IANA, non solo da quello impostato", async () => {
        await renderPanel();
        const timeZone = screen.getByLabelText(/^Fuso orario/);
        expect(timeZone).toHaveTextContent("Europe/Rome");
        expect(screen.getByText(/Adesso lì sono le/)).toBeInTheDocument();

        await userEvent.click(timeZone);
        // Il motivo per cui il campo è cambiato: con il `<datalist>` di prima, aperto sul valore
        // corrente, il browser mostrava solo i suggerimenti che combaciavano con "Europe/Rome".
        const options = within(screen.getByRole("listbox", { name: "Fusi orari" })).getAllByRole("option");
        expect(options.length).toBeGreaterThan(100);

        await userEvent.type(screen.getByLabelText("Cerca fuso orario"), "tokyo");
        await userEvent.click(screen.getByRole("option", { name: /Asia\/Tokyo/ }));
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        await waitFor(() => {
            expect(api.updateCompanySettings).toHaveBeenCalledWith({ ...company, timeZone: "Asia/Tokyo" });
        });
    });

    it("cerca anche per città, senza il trattino basso del nome IANA", async () => {
        await renderPanel();

        await userEvent.click(screen.getByLabelText(/^Fuso orario/));
        await userEvent.type(screen.getByLabelText("Cerca fuso orario"), "buenos aires");

        expect(screen.getByRole("option", { name: /Buenos_Aires/ })).toBeInTheDocument();
    });

    /** Il fuso arriva dal server: se è uno che il browser non conosce, il salvataggio si ferma. */
    it("rifiuta un fuso orario che il browser non riconosce, senza chiamare il server", async () => {
        api.getCompanySettings.mockResolvedValue({ ...company, timeZone: "Europa/Roma" });
        await renderPanel();

        expect(screen.getByLabelText(/^Fuso orario/)).toHaveAttribute("aria-invalid", "true");
        expect(screen.getByText(/Fuso orario non riconosciuto/)).toBeInTheDocument();

        await userEvent.type(screen.getByLabelText(/^Nome/), "!");
        await userEvent.click(screen.getByRole("button", { name: "Salva" }));

        // L'errore si aggiunge al testo d'aiuto del campo, che resta.
        expect(screen.getByLabelText(/^Fuso orario/)).toHaveAccessibleDescription(
            expect.stringMatching(
                /^Scegli un fuso orario dall'elenco, per esempio Europe\/Rome Fuso orario non riconosciuto/
            )
        );
        expect(toast.error).not.toHaveBeenCalled();
        expect(api.updateCompanySettings).not.toHaveBeenCalled();
    });

    /** Il limite è anche sul server, ma così non si carica per niente un file da 20 MB. */
    it("rifiuta un logo più grande di 5 MB prima di caricarlo", async () => {
        await renderPanel();
        const tooBig = new File(["x"], "logo.png", { type: "image/png" });
        Object.defineProperty(tooBig, "size", { value: 6 * 1024 * 1024 });

        fireEvent.change(screen.getByLabelText("Carica nuovo logo"), { target: { files: [tooBig] } });

        expect(screen.getByRole("alert")).toHaveTextContent("Il file supera la dimensione massima di 5 MB");
        expect(toast.error).not.toHaveBeenCalled();
        expect(api.uploadLogo).not.toHaveBeenCalled();
    });

    it("carica il logo e poi permette di tornare a quello predefinito", async () => {
        api.uploadLogo.mockResolvedValue({ hasCustomLogo: true, updatedAt: "2026-09-11T10:00:00.000Z" });
        api.resetLogo.mockResolvedValue({ hasCustomLogo: false, updatedAt: null });
        await renderPanel();
        expect(screen.getByRole("button", { name: "Ripristina logo predefinito" })).toBeDisabled();

        const logo = new File(["png"], "logo.png", { type: "image/png" });
        await userEvent.upload(screen.getByLabelText("Carica nuovo logo"), logo);

        await waitFor(() => {
            expect(screen.getByText("Logo personalizzato attivo")).toBeInTheDocument();
        });
        expect(api.uploadLogo).toHaveBeenCalledWith(logo);

        await userEvent.click(screen.getByRole("button", { name: "Ripristina logo predefinito" }));

        const confirmDialog = await screen.findByRole("dialog", { name: "Ripristina logo predefinito" });
        await userEvent.click(within(confirmDialog).getByRole("button", { name: "Ripristina" }));

        await waitFor(() => {
            expect(screen.getByText("Logo predefinito attivo")).toBeInTheDocument();
        });
    });
});

describe("LogsSettingsPanel", () => {
    const entry = {
        timestamp: "2026-09-11T10:00:00.000Z",
        ip: "10.0.0.5",
        user: "mario",
        action: "POST /api/reports",
        status: 201,
        error: null,
    };

    beforeEach(() => {
        api.getLogRetention.mockResolvedValue({ maxDays: 7 });
    });

    it("dice quando sul server non ci sono log", async () => {
        api.listLogFiles.mockResolvedValue([]);
        renderWithProviders(<LogsSettingsPanel />);

        expect(await screen.findByText("Nessun log disponibile sul server.")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Scarica log selezionato" })).toBeDisabled();
    });

    it("apre il giorno più recente e ne mostra le voci", async () => {
        api.listLogFiles.mockResolvedValue([
            { dayKey: "2026-09-11", sizeBytes: 4096, updatedAt: "2026-09-11T10:00:00.000Z" },
            { dayKey: "2026-09-10", sizeBytes: 2048, updatedAt: "2026-09-10T10:00:00.000Z" },
        ]);
        api.listLogEntries.mockResolvedValue({ items: [entry], totalItems: 1, page: 1, pageSize: 10, totalPages: 1 });
        renderWithProviders(<LogsSettingsPanel />);

        const row = (await within(await screen.findByRole("table")).findByText("POST /api/reports")).closest("tr");
        expect(row).toHaveTextContent("10.0.0.5");
        expect(row).toHaveTextContent("mario");
        expect(api.listLogEntries).toHaveBeenCalledWith("2026-09-11", {
            page: 1,
            pageSize: 10,
            search: "",
            signal: expect.any(AbortSignal),
        });
    });

    it("scarica il log del giorno selezionato", async () => {
        api.listLogFiles.mockResolvedValue([
            { dayKey: "2026-09-11", sizeBytes: 4096, updatedAt: "2026-09-11T10:00:00.000Z" },
        ]);
        api.listLogEntries.mockResolvedValue({ items: [], totalItems: 0, page: 1, pageSize: 10, totalPages: 1 });
        const location = { ...window.location, href: "" };
        Object.defineProperty(window, "location", { value: location, configurable: true });
        renderWithProviders(<LogsSettingsPanel />);

        await waitFor(() => {
            expect(screen.getByRole("button", { name: "Scarica log selezionato" })).toBeEnabled();
        });
        await userEvent.click(screen.getByRole("button", { name: "Scarica log selezionato" }));

        expect(location.href).toBe("/logs/2026-09-11/download");
    });
});
