import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import type { ComponentProps } from "react";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

// L'API è mockata al confine di `@/lib/api`, che è come la importa tutto il resto dell'app.
const login = vi.fn();
const verifyTwoFactorLogin = vi.fn();

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        login: (...args: unknown[]) => login(...args),
        verifyTwoFactorLogin: (...args: unknown[]) => verifyTwoFactorLogin(...args),
        logout: vi.fn(),
        getMe: vi.fn().mockRejectedValue(new Error("nessuna sessione")),
    };
});

// Le preferenze sul server hanno i loro test (`preferencesSync.test.ts`): qui niente rete.
vi.mock("@/lib/preferencesSync", () => ({
    hydratePreferences: vi.fn().mockResolvedValue(undefined),
    flushPreferences: vi.fn().mockResolvedValue(undefined),
    disablePreferencesSync: vi.fn(),
}));

import { AxiosError, AxiosHeaders } from "axios";
import { AuthProvider } from "@/components/auth-provider";
import LoginPage from "./LoginPage";

const user = {
    id: 1,
    username: "mario",
    createdAt: new Date("2026-01-01").toISOString(),
    mustChangePassword: false,
    active: true,
    isAdmin: false,
    twoFactorEnabled: true,
    twoFactorSetupRequired: false,
};

const buildAxiosError = (message: string, status: number) => {
    const config = { headers: new AxiosHeaders() };
    return new AxiosError("Request failed", "ERR_BAD_REQUEST", config, null, {
        data: { message },
        status,
        statusText: "Error",
        headers: {},
        config,
    });
};

const renderLoginPage = (initialEntries?: ComponentProps<typeof MemoryRouter>["initialEntries"]) =>
    render(
        <MemoryRouter initialEntries={initialEntries}>
            <AuthProvider>
                <LoginPage />
            </AuthProvider>
        </MemoryRouter>
    );

const submitCredentials = async () => {
    await userEvent.type(screen.getByLabelText("Nome utente"), "mario");
    await userEvent.type(screen.getByLabelText("Password"), "segreta1!");
    await userEvent.click(screen.getByRole("button", { name: /Accedi/ }));
};

describe("LoginPage", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("entra direttamente quando la 2FA non è attiva", async () => {
        login.mockResolvedValue({ status: "authenticated", user: { ...user, twoFactorEnabled: false } });

        renderLoginPage();
        await submitCredentials();

        await waitFor(() => {
            expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
        });
        expect(verifyTwoFactorLogin).not.toHaveBeenCalled();
    });

    it("chiede il codice invece di entrare quando la 2FA è attiva", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        renderLoginPage();
        await submitCredentials();

        expect(await screen.findByLabelText("Codice di verifica")).toBeInTheDocument();
        // Nessun passaggio all'app finché il secondo fattore non è stato verificato: è la
        // ragione per cui la 2FA esiste, e qui sarebbe silenziosamente aggirabile.
        expect(navigate).not.toHaveBeenCalled();
    });

    it("porta nell'app dopo il codice corretto, passando il challenge ricevuto", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });
        verifyTwoFactorLogin.mockResolvedValue(user);

        renderLoginPage();
        await submitCredentials();

        await userEvent.type(await screen.findByLabelText("Codice di verifica"), "123456");

        await waitFor(() => {
            expect(verifyTwoFactorLogin).toHaveBeenCalledWith("abc123", "123456");
        });
        expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    });

    it("verifica da solo alla sesta cifra, senza Invio né clic su Verifica", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });
        verifyTwoFactorLogin.mockResolvedValue(user);

        renderLoginPage();
        await submitCredentials();

        const codeInput = await screen.findByLabelText("Codice di verifica");
        await userEvent.type(codeInput, "12345");
        expect(verifyTwoFactorLogin).not.toHaveBeenCalled();

        await userEvent.type(codeInput, "6");

        await waitFor(() => {
            expect(verifyTwoFactorLogin).toHaveBeenCalledWith("abc123", "123456");
        });
        expect(verifyTwoFactorLogin).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    });

    it("lascia riprovare quando il codice è sbagliato ma il challenge è ancora aperto", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });
        verifyTwoFactorLogin.mockRejectedValue(buildAxiosError("Codice non valido", 401));

        renderLoginPage();
        await submitCredentials();

        await userEvent.type(await screen.findByLabelText("Codice di verifica"), "000000");

        await waitFor(() => {
            expect(screen.getByLabelText("Codice di verifica")).toHaveValue("");
        });
        expect(screen.getByLabelText("Codice di verifica")).toBeInTheDocument();
    });

    /**
     * Il 410 dice che il challenge non esiste più — scaduto, o bruciato da troppi tentativi.
     * Restare sul campo del codice lascerebbe l'utente a insistere su qualcosa che non può
     * più funzionare, senza capire perché.
     */
    it("riporta alla password quando il challenge non esiste più", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });
        verifyTwoFactorLogin.mockRejectedValue(buildAxiosError("Troppi codici errati. Ripeti l'accesso.", 410));

        renderLoginPage();
        await submitCredentials();

        await userEvent.type(await screen.findByLabelText("Codice di verifica"), "000000");

        expect(await screen.findByLabelText("Nome utente")).toBeInTheDocument();
        expect(screen.queryByLabelText("Codice di verifica")).not.toBeInTheDocument();
        expect(screen.getByLabelText("Password")).toHaveAccessibleDescription(
            "Troppi codici errati. Ripeti l'accesso."
        );
    });

    it("permette di passare a un codice di recupero", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        renderLoginPage();
        await submitCredentials();

        await userEvent.click(await screen.findByRole("button", { name: "Usa un codice di recupero" }));

        expect(screen.getByLabelText("Codice di recupero")).toHaveFocus();
    });

    it("scrive il codice di recupero senza maiuscole né correzioni della tastiera", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        renderLoginPage();
        await submitCredentials();
        await userEvent.click(await screen.findByRole("button", { name: "Usa un codice di recupero" }));

        const input = screen.getByLabelText("Codice di recupero");
        expect(input).toHaveAttribute("autocapitalize", "none");
        expect(input).toHaveAttribute("autocorrect", "off");
        expect(input).toHaveAttribute("spellcheck", "false");
    });

    /**
     * Il correttore sì, la maiuscola automatica no: i nomi utente sono di norma con l'iniziale
     * maiuscola ("Ivan"), e il confronto del server è esatto di proposito.
     */
    it("non fa correggere il nome utente alla tastiera, ma lascia la maiuscola automatica", () => {
        renderLoginPage();
        const input = screen.getByLabelText("Nome utente");

        expect(input).toHaveAttribute("autocorrect", "off");
        expect(input).toHaveAttribute("spellcheck", "false");
        expect(input).not.toHaveAttribute("autocapitalize");
    });

    /** Anche con un `from` nello stato (vecchi link, sessione scaduta) si atterra sulla dashboard. */
    it("dopo l'accesso va sempre alla dashboard", async () => {
        login.mockResolvedValue({ status: "authenticated", user: { ...user, twoFactorEnabled: false } });

        renderLoginPage([{ pathname: "/login", state: { from: { pathname: "/reports" } } }]);
        await submitCredentials();

        await waitFor(() => {
            expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
        });
    });

    /**
     * Le due schermate hanno la stessa struttura: senza accorgimenti React riusa l'input del
     * nome utente come campo del codice, e `autoFocus` — che vale solo al montaggio — non scatta.
     */
    it("mette il focus sul campo del codice appena viene chiesto", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        renderLoginPage();
        await submitCredentials();

        expect(await screen.findByLabelText("Codice di verifica")).toHaveFocus();
    });

    it("riporta il focus sul campo dopo un codice sbagliato", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });
        verifyTwoFactorLogin.mockRejectedValue(buildAxiosError("Codice non valido", 401));

        renderLoginPage();
        await submitCredentials();

        await userEvent.type(await screen.findByLabelText("Codice di verifica"), "000000");

        await waitFor(() => {
            expect(screen.getByLabelText("Codice di verifica")).toHaveFocus();
        });
        expect(screen.getByLabelText("Codice di verifica")).toHaveAccessibleDescription("Codice non valido");
    });

    it("segnala sotto ciascun campo quello che manca, senza chiamare il server", async () => {
        renderLoginPage();

        await userEvent.click(screen.getByRole("button", { name: /Accedi/ }));

        expect(screen.getByLabelText("Nome utente")).toHaveAccessibleDescription("Inserisci il nome utente");
        expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Inserisci la password");
        expect(screen.getByLabelText("Nome utente")).toHaveFocus();
        expect(login).not.toHaveBeenCalled();
    });

    it("mostra il rifiuto del server sotto la password e lo toglie quando si riscrive", async () => {
        login.mockRejectedValue(buildAxiosError("Credenziali non valide", 401));

        renderLoginPage();
        await submitCredentials();

        const passwordInput = await screen.findByLabelText("Password");
        await waitFor(() => {
            expect(passwordInput).toHaveAccessibleDescription("Credenziali non valide");
        });
        expect(passwordInput).toHaveAttribute("aria-invalid", "true");

        await userEvent.type(passwordInput, "x");

        expect(passwordInput).not.toHaveAttribute("aria-invalid");
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("toglie gli spazi dal nome utente prima di mandarlo", async () => {
        login.mockResolvedValue({ status: "authenticated", user: { ...user, twoFactorEnabled: false } });

        renderLoginPage();
        await userEvent.type(screen.getByLabelText("Nome utente"), "  Mario ");
        await userEvent.type(screen.getByLabelText("Password"), "segreta1!");
        await userEvent.click(screen.getByRole("button", { name: /Accedi/ }));

        await waitFor(() => {
            expect(login).toHaveBeenCalledWith("Mario", "segreta1!");
        });
    });

    it("mostra e nasconde la password a richiesta", async () => {
        renderLoginPage();
        const password = screen.getByLabelText("Password");
        expect(password).toHaveAttribute("type", "password");

        const toggle = screen.getByRole("button", { name: "Mostra password" });
        expect(toggle).toHaveAttribute("aria-pressed", "false");
        // 36px col mouse, 44px sul touch.
        expect(toggle).toHaveClass("size-9", "pointer-coarse:size-11");
        await userEvent.click(toggle);
        expect(password).toHaveAttribute("type", "text");
        expect(screen.getByRole("button", { name: "Nascondi password" })).toHaveAttribute("aria-pressed", "true");

        await userEvent.click(screen.getByRole("button", { name: "Nascondi password" }));
        expect(password).toHaveAttribute("type", "password");
    });

    it("senza codice non chiama il server e dice che manca, secondo il tipo di codice", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        renderLoginPage();
        await submitCredentials();

        await userEvent.click(await screen.findByRole("button", { name: /Verifica/ }));
        expect(screen.getByLabelText("Codice di verifica")).toHaveAccessibleDescription(
            "Inserisci il codice di verifica"
        );

        await userEvent.click(screen.getByRole("button", { name: "Usa un codice di recupero" }));
        // Passare all'altro tipo di codice toglie l'errore del precedente.
        expect(screen.getByLabelText("Codice di recupero")).not.toHaveAttribute("aria-invalid");
        await userEvent.click(screen.getByRole("button", { name: /Verifica/ }));
        expect(screen.getByLabelText("Codice di recupero")).toHaveAccessibleDescription(
            "Inserisci un codice di recupero"
        );
        expect(screen.getByLabelText("Codice di recupero")).toHaveFocus();
        expect(verifyTwoFactorLogin).not.toHaveBeenCalled();
    });

    it("manda il codice di recupero senza spazi attorno", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });
        verifyTwoFactorLogin.mockResolvedValue(user);

        renderLoginPage();
        await submitCredentials();
        await userEvent.click(await screen.findByRole("button", { name: "Usa un codice di recupero" }));
        await userEvent.type(screen.getByLabelText("Codice di recupero"), " ABCD2345");
        await userEvent.click(screen.getByRole("button", { name: /Verifica/ }));

        await waitFor(() => {
            expect(verifyTwoFactorLogin).toHaveBeenCalledWith("abc123", "ABCD2345");
        });
        expect(navigate).toHaveBeenCalledWith("/dashboard", { replace: true });
    });

    it("si può tornare al codice dell'app dopo aver scelto quello di recupero", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        renderLoginPage();
        await submitCredentials();
        await userEvent.click(await screen.findByRole("button", { name: "Usa un codice di recupero" }));
        await userEvent.type(screen.getByLabelText("Codice di recupero"), "ABCD");

        await userEvent.click(screen.getByRole("button", { name: "Usa il codice dell'app di autenticazione" }));

        expect(screen.getByLabelText("Codice di verifica")).toHaveValue("");
        expect(screen.queryByLabelText("Codice di recupero")).not.toBeInTheDocument();
    });

    /** "Torna indietro" riparte dalle credenziali: la password si riscrive, il nome utente resta. */
    it("con Torna indietro riparte dalle credenziali scartando la password", async () => {
        login.mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        renderLoginPage();
        await submitCredentials();
        await userEvent.click(await screen.findByRole("button", { name: "Torna indietro" }));

        expect(screen.getByLabelText("Nome utente")).toHaveValue("mario");
        expect(screen.getByLabelText("Password")).toHaveValue("");
        expect(screen.queryByLabelText("Codice di verifica")).not.toBeInTheDocument();
        expect(screen.getByLabelText("Password")).not.toHaveAttribute("aria-invalid");
    });

    it("dopo un errore sulla password la svuota per riscriverla", async () => {
        login.mockRejectedValue(buildAxiosError("Credenziali non valide", 401));

        renderLoginPage();
        await submitCredentials();

        await waitFor(() => {
            expect(screen.getByLabelText("Password")).toHaveValue("");
        });
        expect(screen.getByLabelText("Password")).toHaveFocus();
        expect(screen.getByLabelText("Nome utente")).toHaveValue("mario");
    });
});
