import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const navigate = vi.fn();

vi.mock("react-router-dom", async () => {
    const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
    return { ...actual, useNavigate: () => navigate };
});

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return { ...errors, changeOwnPassword: vi.fn() };
});

const toastError = vi.fn();

vi.mock("sonner", () => ({ toast: { error: (...args: unknown[]) => toastError(...args), success: vi.fn() } }));

import { AuthProviderContext, initialAuthProviderState } from "./auth-provider-context";
import MainSidebar from "./main-sidebar";
import { SidebarProvider } from "./ui/sidebar";
import { UserBadge } from "./user-badge";
import UnhandledErrorPage from "@/pages/UnhandledErrorPage";
import type { UserDto } from "@/lib/api";
import { renderWithProviders } from "@/test/render";

const user: UserDto = {
    id: 1,
    username: "mario",
    createdAt: "2026-01-01T00:00:00.000Z",
    mustChangePassword: false,
    active: true,
    isAdmin: false,
    twoFactorEnabled: false,
    twoFactorSetupRequired: false,
    collaboratorId: null,
};

beforeEach(() => {
    vi.clearAllMocks();
});

describe("MainSidebar", () => {
    const renderSidebar = (route: string) =>
        renderWithProviders(
            <SidebarProvider>
                <MainSidebar />
            </SidebarProvider>,
            { route }
        );

    const currentLinks = () =>
        screen.getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");

    /** Anche dentro una scheda (`/clients/3`) la voce della sezione resta evidenziata. */
    it("evidenzia la sezione corrente, anche nelle sottopagine", () => {
        renderSidebar("/clients/3");

        expect(currentLinks().map((link) => link.textContent)).toEqual(["Clienti"]);
        expect(currentLinks()[0]).toHaveAttribute("data-active", "true");
    });

    it("non confonde sezioni con lo stesso prefisso", () => {
        // "/interventionsx" non è la sezione Interventi.
        renderSidebar("/interventionsx");

        expect(currentLinks()).toEqual([]);
    });

    /**
     * Link veri, non pulsanti: è quello che permette Ctrl+clic e "apri in un'altra scheda".
     * Il clic normale resta una navigazione interna (qui niente `navigate`: la fa il `Link`).
     */
    it("le voci sono link alle sezioni, impostazioni comprese", async () => {
        renderSidebar("/dashboard");

        expect(screen.getByRole("link", { name: "Clienti" })).toHaveAttribute("href", "/clients");
        expect(screen.getByRole("link", { name: "Cassa" })).toHaveAttribute("href", "/cash");
        expect(screen.getByRole("link", { name: "Da acquistare" })).toHaveAttribute("href", "/purchases");
        expect(screen.getByRole("link", { name: "Impostazioni" })).toHaveAttribute("href", "/settings");

        await userEvent.click(screen.getByRole("link", { name: "Impostazioni" }));

        await waitFor(() => {
            expect(screen.getByRole("link", { name: "Impostazioni" })).toHaveAttribute("aria-current", "page");
        });
    });

    it("«Cassa» e «Da acquistare» stanno sopra «Documentazione», in fondo alla barra", () => {
        renderSidebar("/dashboard");

        const footerLinks = screen
            .getAllByRole("link")
            .map((link) => link.textContent?.replace(" (si apre in una nuova scheda)", ""))
            .slice(-4);

        expect(footerLinks).toEqual(["Cassa", "Da acquistare", "Documentazione", "Impostazioni"]);
    });

    it("evidenzia «Cassa» quando è la pagina aperta", () => {
        renderSidebar("/cash");

        expect(currentLinks().map((link) => link.textContent)).toEqual(["Cassa"]);
    });

    it("evidenzia «Da acquistare» quando è la pagina aperta", () => {
        renderSidebar("/purchases");

        expect(currentLinks().map((link) => link.textContent)).toEqual(["Da acquistare"]);
    });

    describe("gruppi", () => {
        beforeEach(() => {
            window.localStorage.clear();
        });

        it("le voci dirette restano fuori dai gruppi, i gruppi sono chiusi", () => {
            renderSidebar("/dashboard");

            for (const name of ["Dashboard", "Interventi", "Clienti"]) {
                expect(screen.getByRole("link", { name })).toBeInTheDocument();
            }

            for (const name of ["Contratti", "Anagrafiche"]) {
                expect(screen.getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
            }

            expect(screen.queryByRole("link", { name: "Tecnici esterni" })).not.toBeInTheDocument();
            expect(screen.queryByRole("link", { name: "Fornitori" })).not.toBeInTheDocument();
        });

        it("si apre da solo il gruppo che contiene la pagina aperta, anche in una sottopagina", () => {
            renderSidebar("/technicians/4");

            expect(screen.getByRole("button", { name: "Anagrafiche" })).toHaveAttribute("aria-expanded", "true");
            expect(screen.getByRole("button", { name: "Contratti" })).toHaveAttribute("aria-expanded", "false");
            expect(currentLinks().map((link) => link.textContent)).toEqual(["Tecnici esterni"]);
            expect(screen.getByRole("link", { name: "Collaboratori" })).toHaveAttribute("href", "/collaborators");
            expect(screen.getByRole("link", { name: "Dispositivi" })).toHaveAttribute("href", "/devices");
            expect(screen.getByRole("link", { name: "Dispositivi clienti" })).toHaveAttribute(
                "href",
                "/customer-devices"
            );
            expect(screen.getByRole("link", { name: "Difetti" })).toHaveAttribute("href", "/issues");
        });

        it("il gruppo dei contratti ha Contratti e Fornitori", async () => {
            renderSidebar("/dashboard");

            await userEvent.click(screen.getByRole("button", { name: "Contratti" }));

            expect(screen.getByRole("link", { name: "Contratti" })).toHaveAttribute("href", "/contracts");
            expect(screen.getByRole("link", { name: "Fornitori" })).toHaveAttribute("href", "/providers");
        });

        it("ricorda in localStorage se il gruppo è aperto, e lo rilegge al montaggio", async () => {
            const { unmount } = renderSidebar("/dashboard");

            await userEvent.click(screen.getByRole("button", { name: "Anagrafiche" }));
            expect(window.localStorage.getItem("sidebar-group-directories")).toBe("open");

            unmount();
            renderSidebar("/dashboard");
            expect(screen.getByRole("button", { name: "Anagrafiche" })).toHaveAttribute("aria-expanded", "true");

            await userEvent.click(screen.getByRole("button", { name: "Anagrafiche" }));
            expect(window.localStorage.getItem("sidebar-group-directories")).toBe("closed");
        });

        it("funziona anche se localStorage non è accessibile", async () => {
            const getItem = vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
                throw new Error("negato");
            });
            const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
                throw new Error("negato");
            });

            try {
                renderSidebar("/dashboard");
                await userEvent.click(screen.getByRole("button", { name: "Contratti" }));

                expect(screen.getByRole("link", { name: "Fornitori" })).toBeInTheDocument();
            } finally {
                getItem.mockRestore();
                setItem.mockRestore();
            }
        });

        it("a barra ridotta a icone il gruppo apre un menu a lato con le sue voci", async () => {
            renderWithProviders(
                <SidebarProvider defaultOpen={false}>
                    <MainSidebar />
                </SidebarProvider>,
                { route: "/dashboard" }
            );

            await userEvent.click(screen.getByRole("button", { name: "Anagrafiche" }));

            expect(await screen.findByRole("menuitem", { name: "Tecnici esterni" })).toHaveAttribute(
                "href",
                "/technicians"
            );
            expect(screen.getByRole("menuitem", { name: "Difetti" })).toBeInTheDocument();
        });
    });

    it("la documentazione si apre in un'altra scheda, sulla guida all'uso", () => {
        renderSidebar("/dashboard");

        const docs = screen.getByRole("link", { name: /^Documentazione\s*\(si apre in una nuova scheda\)$/ });
        expect(docs).toHaveAttribute("href", "https://ivanerricis.github.io/easylab-web/guida/");
        expect(docs).toHaveAttribute("target", "_blank");
        expect(docs).toHaveAttribute("rel", "noopener noreferrer");
        // Lo dice anche a chi non vede l'icona.
        expect(docs).toHaveTextContent("(si apre in una nuova scheda)");
    });
});

describe("UserBadge", () => {
    const logout = vi.fn();

    const renderBadge = (currentUser: UserDto | null) =>
        renderWithProviders(
            <AuthProviderContext.Provider
                value={{ ...initialAuthProviderState, isLoading: false, user: currentUser, logout }}
            >
                <UserBadge />
            </AuthProviderContext.Provider>
        );

    it("non mostra nulla senza utente", () => {
        const { container } = renderBadge(null);

        expect(container).toBeEmptyDOMElement();
    });

    it("mostra le iniziali e il nome dell'utente", async () => {
        renderBadge(user);

        const trigger = screen.getByRole("button", { name: "Account utente" });
        expect(trigger).toHaveTextContent("MA");

        await userEvent.click(trigger);

        expect(screen.getByText("mario", { selector: "span" })).toBeInTheDocument();
    });

    it("offre la gestione utenti solo agli amministratori", async () => {
        const { unmount } = renderBadge(user);
        await userEvent.click(screen.getByRole("button", { name: "Account utente" }));
        expect(screen.queryByRole("menuitem", { name: "Gestisci utenti" })).not.toBeInTheDocument();
        unmount();

        renderBadge({ ...user, isAdmin: true });
        await userEvent.click(screen.getByRole("button", { name: "Account utente" }));
        await userEvent.click(screen.getByRole("menuitem", { name: "Gestisci utenti" }));

        expect(navigate).toHaveBeenCalledWith("/settings?section=users");
    });

    it("apre il cambio password", async () => {
        renderBadge(user);

        await userEvent.click(screen.getByRole("button", { name: "Account utente" }));
        await userEvent.click(screen.getByRole("menuitem", { name: "Cambia password" }));

        expect(await screen.findByRole("dialog", { name: "Cambia password" })).toBeInTheDocument();
    });

    it("esce, e segnala se non ci riesce", async () => {
        logout.mockRejectedValue(new Error("Rete non raggiungibile"));
        renderBadge(user);

        await userEvent.click(screen.getByRole("button", { name: "Account utente" }));
        await userEvent.click(screen.getByRole("menuitem", { name: "Esci" }));

        expect(logout).toHaveBeenCalled();
        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("Rete non raggiungibile");
        });
    });
});

describe("UnhandledErrorPage", () => {
    it("usa Riprova per richiamare chi l'ha mostrata", async () => {
        const onRetry = vi.fn();
        renderWithProviders(<UnhandledErrorPage onRetry={onRetry} />);

        expect(screen.getByText("Si è verificato un errore inatteso")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Riprova" }));

        expect(onRetry).toHaveBeenCalled();
    });

    it("senza chi la richiami, Riprova ricarica la pagina", async () => {
        const reload = vi.fn();
        Object.defineProperty(window, "location", { value: { ...window.location, reload }, configurable: true });
        renderWithProviders(<UnhandledErrorPage title="Pagina rotta" message="Dettagli" />);

        expect(screen.getByText("Pagina rotta")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Riprova" }));

        expect(reload).toHaveBeenCalled();
    });
});
