import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AppErrorBoundary from "./app-error-boundary";

/**
 * React stampa comunque l'errore intercettato su console.error: senza questo silenziatore
 * l'output dei test è pieno di stack trace attesi e i problemi veri si perdono.
 */
let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
    consoleErrorSpy.mockRestore();
});

const Exploding = ({ shouldThrow }: { shouldThrow: boolean }) => {
    if (shouldThrow) {
        throw new Error("errore di rendering");
    }

    return <p>Contenuto applicativo</p>;
};

describe("AppErrorBoundary", () => {
    it("mostra i figli quando non ci sono errori", () => {
        render(
            <AppErrorBoundary>
                <Exploding shouldThrow={false} />
            </AppErrorBoundary>
        );

        expect(screen.getByText("Contenuto applicativo")).toBeInTheDocument();
    });

    it("mostra la pagina di errore quando un figlio esplode in rendering", () => {
        render(
            <AppErrorBoundary>
                <Exploding shouldThrow />
            </AppErrorBoundary>
        );

        expect(screen.getByText(/Si è verificato un errore inatteso/i)).toBeInTheDocument();
        expect(screen.queryByText("Contenuto applicativo")).not.toBeInTheDocument();
        expect(consoleErrorSpy).toHaveBeenCalled();
    });

    /**
     * "Riprova" deve azzerare lo stato del boundary, non ricaricare la pagina: se il
     * reset non avvenisse, l'utente resterebbe bloccato sulla schermata di errore anche
     * dopo che la causa è stata rimossa.
     */
    it("il pulsante Riprova rimonta i figli", async () => {
        const user = userEvent.setup();

        const Harness = () => {
            const [shouldThrow, setShouldThrow] = useState(true);

            return (
                <>
                    <button onClick={() => setShouldThrow(false)}>Risolvi</button>
                    <AppErrorBoundary>
                        <Exploding shouldThrow={shouldThrow} />
                    </AppErrorBoundary>
                </>
            );
        };

        render(<Harness />);

        expect(screen.getByText(/Si è verificato un errore inatteso/i)).toBeInTheDocument();

        // Rimuove la causa dell'errore, poi chiede al boundary di riprovare.
        await user.click(screen.getByRole("button", { name: "Risolvi" }));
        await user.click(screen.getByRole("button", { name: /Riprova/i }));

        expect(screen.getByText("Contenuto applicativo")).toBeInTheDocument();
    });

    /**
     * Con il file di una pagina che non si carica (una rotta `lazy` dopo un aggiornamento),
     * ridisegnare non basta: React ricorda il caricamento fallito. Lì "Riprova" ricarica.
     */
    it("se non si è caricato il file di una pagina, Riprova ricarica la pagina", async () => {
        const user = userEvent.setup();
        const reload = vi.fn();
        vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload });

        const FailedChunk = () => {
            throw new TypeError("Failed to fetch dynamically imported module: /src/pages/reports/ReportPage.tsx");
        };

        render(
            <AppErrorBoundary>
                <FailedChunk />
            </AppErrorBoundary>
        );

        // Non è un guasto: l'app è stata aggiornata, e il testo lo dice.
        expect(screen.getByRole("heading", { name: "È uscita una nuova versione" })).toBeInTheDocument();
        expect(screen.queryByText(/Si è verificato un errore inatteso/i)).not.toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Ricarica la pagina" }));

        expect(reload).toHaveBeenCalled();
    });

    /**
     * L'errore non dipende da qualcosa che passa da solo: dopo "Riprova" il ridisegno esplode
     * di nuovo. Prima la schermata tornava identica e il pulsante sembrava non fare niente.
     */
    it("se l'errore si ripete subito dopo Riprova, ricarica la pagina", async () => {
        const user = userEvent.setup();
        const reload = vi.fn();
        vi.spyOn(window, "location", "get").mockReturnValue({ ...window.location, reload });

        render(
            <AppErrorBoundary>
                <Exploding shouldThrow />
            </AppErrorBoundary>
        );

        await user.click(screen.getByRole("button", { name: /Riprova/i }));

        expect(reload).toHaveBeenCalledTimes(1);
    });
});
