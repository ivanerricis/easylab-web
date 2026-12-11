import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { ContractHoursDto } from "@/types/dtos";
import ContractHoursCell from "./contract-hours-cell";

const hours = (usedHours: number, includedHours: number | null): ContractHoursDto => ({
    period: "contract",
    month: null,
    usedHours,
    includedHours,
    remainingHours: includedHours === null ? null : includedHours - usedHours,
});

describe("ContractHoursCell", () => {
    it("senza ore (noleggio) mostra un trattino", () => {
        render(<ContractHoursCell hours={null} />);

        expect(screen.getByText("-")).toBeInTheDocument();
    });

    it("con ore illimitate mostra solo le ore usate, senza soglie", () => {
        render(<ContractHoursCell hours={hours(12, null)} />);

        expect(screen.getByText("12 h")).toBeInTheDocument();
    });

    it("sotto l'80% è neutro e senza parole di avviso", () => {
        render(<ContractHoursCell hours={hours(7, 10)} />);

        const cell = screen.getByText(/7 h di 10 h/);

        expect(cell).toHaveClass("text-foreground");
        expect(cell).not.toHaveTextContent("esaurimento");
    });

    it("dall'80% è gialla e lo dice a parole", () => {
        render(<ContractHoursCell hours={hours(8, 10)} />);

        expect(screen.getByText(/8 h di 10 h/)).toHaveClass("text-status-yellow-foreground");
        expect(screen.getByText(/in esaurimento/)).toBeInTheDocument();
    });

    it("al 100% è rossa: «esaurite» a pari, «superate» oltre", () => {
        const { rerender } = render(<ContractHoursCell hours={hours(10, 10)} />);

        expect(screen.getByText(/10 h di 10 h/)).toHaveClass("text-status-red-foreground");
        expect(screen.getByText(/esaurite/)).toBeInTheDocument();

        rerender(<ContractHoursCell hours={hours(12.5, 10)} />);

        expect(screen.getByText(/12,5 h di 10 h/)).toHaveClass("text-status-red-foreground");
        expect(screen.getByText(/superate/)).toBeInTheDocument();
    });
});
