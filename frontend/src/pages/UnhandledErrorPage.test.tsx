import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import UnhandledErrorPage from "./UnhandledErrorPage";

const Where = () => <p data-testid="where">{useLocation().pathname}</p>;

describe("UnhandledErrorPage: vai alla dashboard", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    /** Dentro il router cambia solo la rotta: prima `window.location.href` ricaricava tutta l'app. */
    it("dentro il router naviga senza ricaricare e avvisa il confine d'errore", async () => {
        const assign = vi.fn();
        vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, assign } as Location);
        const onLeave = vi.fn();

        render(
            <MemoryRouter initialEntries={["/error"]}>
                <Routes>
                    <Route path="*" element={<UnhandledErrorPage onLeave={onLeave} />} />
                </Routes>
                <Where />
            </MemoryRouter>
        );

        await userEvent.click(screen.getByRole("button", { name: "Vai alla dashboard" }));

        expect(screen.getByTestId("where")).toHaveTextContent("/dashboard");
        expect(onLeave).toHaveBeenCalledTimes(1);
        expect(assign).not.toHaveBeenCalled();
    });

    /** Fuori dal router non c'è `useNavigate`: resta la navigazione completa. */
    it("fuori dal router ricade sulla navigazione completa", async () => {
        const location = { href: "/error" } as Location;
        vi.spyOn(window, "location", "get").mockReturnValue(location);

        render(<UnhandledErrorPage />);

        await userEvent.click(screen.getByRole("button", { name: "Vai alla dashboard" }));

        expect(location.href).toBe("/dashboard");
    });
});

describe("UnhandledErrorPage: struttura", () => {
    /** Da `div` il titolo non si trovava navigando per titoli, e senza un titolo non si capiva cosa fosse successo. */
    it("il titolo è l'h1 della pagina", () => {
        render(<UnhandledErrorPage title="Pagina rotta" />);

        expect(screen.getByRole("heading", { level: 1, name: "Pagina rotta" })).toBeInTheDocument();
    });

    it("il testo del pulsante principale si può cambiare", () => {
        render(<UnhandledErrorPage retryLabel="Ricarica la pagina" />);

        expect(screen.getByRole("button", { name: "Ricarica la pagina" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Riprova" })).not.toBeInTheDocument();
    });

    /** Fuori dal layout (crash del layout stesso) la pagina è tutto quello che c'è. */
    it("da sola è il contenuto principale", () => {
        render(<UnhandledErrorPage />);

        expect(screen.getByRole("main")).toBeInTheDocument();
    });

    /** Dentro il layout il `<main>` c'è già: un secondo annidato verrebbe annunciato due volte. */
    it("dentro il <main> del layout non ne aggiunge un secondo", () => {
        render(
            <main>
                <UnhandledErrorPage />
            </main>
        );

        expect(screen.getAllByRole("main")).toHaveLength(1);
    });
});
