import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { CashReasonText, extractInterventionRefs, hasInterventionRefs } from "./cashReason";

describe("extractInterventionRefs", () => {
    it("legge tutti i #numero, nell'ordine in cui compaiono e senza doppioni", () => {
        expect(extractInterventionRefs("Ricambio per #1471 e #1480, ancora #1471")).toEqual([1471, 1480]);
    });

    it("non trova niente in un testo senza numeri o con un # isolato", () => {
        expect(extractInterventionRefs("Versamento in banca # 5 e #abc")).toEqual([]);
    });

    it("scarta #0 e i numeri troppo grandi per essere un id", () => {
        expect(extractInterventionRefs("#0 #99999999999999999999 #7")).toEqual([7]);
    });
});

describe("hasInterventionRefs", () => {
    it("dice se c'è almeno un riferimento", () => {
        expect(hasInterventionRefs("per #12")).toBe(true);
        expect(hasInterventionRefs("per niente")).toBe(false);
    });
});

describe("CashReasonText", () => {
    const renderText = (reason: string) =>
        render(
            <MemoryRouter>
                <p data-testid="reason">
                    <CashReasonText reason={reason} />
                </p>
            </MemoryRouter>
        );

    it("trasforma ogni #numero in un link all'intervento e lascia il resto com'è", () => {
        renderText("Vetro per #1471 e cavo per #1480.");

        expect(screen.getByRole("link", { name: "#1471" })).toHaveAttribute("href", "/interventions/1471");
        expect(screen.getByRole("link", { name: "#1480" })).toHaveAttribute("href", "/interventions/1480");
        expect(screen.getByTestId("reason")).toHaveTextContent("Vetro per #1471 e cavo per #1480.");
    });

    it("un testo senza numeri resta testo semplice", () => {
        renderText("Versamento in banca");

        expect(screen.queryByRole("link")).not.toBeInTheDocument();
        expect(screen.getByTestId("reason")).toHaveTextContent("Versamento in banca");
    });

    it("non interpreta il testo come HTML", () => {
        renderText("<b>grassetto</b> #5");

        expect(screen.getByTestId("reason").querySelector("b")).toBeNull();
        expect(screen.getByRole("link", { name: "#5" })).toBeInTheDocument();
    });
});
