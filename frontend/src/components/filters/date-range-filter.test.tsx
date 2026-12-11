import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { pickDate } from "@/test/pickDate";
import { renderWithProviders as render } from "@/test/render";
import DateRangeFilter from "./date-range-filter";

/** Wrapper con stato reale: il vincolo min/max dipende dai valori correnti dei due campi. */
const Harness = ({ initialFrom, initialTo }: { initialFrom?: string; initialTo?: string }) => {
    const [dateFrom, setDateFrom] = useState<string | undefined>(initialFrom);
    const [dateTo, setDateTo] = useState<string | undefined>(initialTo);

    return (
        <DateRangeFilter
            dateFrom={dateFrom}
            onDateFromChange={setDateFrom}
            dateTo={dateTo}
            onDateToChange={setDateTo}
            onClearDates={() => {
                setDateFrom(undefined);
                setDateTo(undefined);
            }}
        />
    );
};

const startField = () => screen.getByRole("button", { name: "Data di inizio" });
const endField = () => screen.getByRole("button", { name: "Data di fine" });
const dayCell = (isoDate: string) => document.querySelector(`[data-day="${isoDate}"] button`);

describe("DateRangeFilter", () => {
    it("le etichette dei campi si possono sostituire, di serie sono Data di inizio/fine", () => {
        const noop = () => {};
        const { unmount } = render(
            <DateRangeFilter
                dateFrom={undefined}
                onDateFromChange={noop}
                dateTo={undefined}
                onDateToChange={noop}
                onClearDates={noop}
            />
        );
        expect(startField()).toHaveTextContent("Data inizio");
        unmount();

        render(
            <DateRangeFilter
                dateFrom={undefined}
                onDateFromChange={noop}
                dateTo={undefined}
                onDateToChange={noop}
                onClearDates={noop}
                fieldLabels={{
                    fromPlaceholder: "Creato dal",
                    fromAriaLabel: "Creato dal",
                    toPlaceholder: "Creato al",
                    toAriaLabel: "Creato al",
                }}
            />
        );
        expect(screen.getByRole("button", { name: "Creato dal" })).toHaveTextContent("Creato dal");
        expect(screen.getByRole("button", { name: "Creato al" })).toHaveTextContent("Creato al");
    });

    it("impedisce di scegliere un inizio successivo alla fine, e viceversa", async () => {
        const user = userEvent.setup();
        render(<Harness initialFrom="2026-03-10" initialTo="2026-03-20" />);

        // È il vincolo che giustifica l'esistenza del componente: prima viveva in due
        // copie identiche, in reports-filters e interventions-filters.
        await user.click(startField());
        expect(dayCell("2026-03-21")).toBeDisabled();
        expect(dayCell("2026-03-20")).toBeEnabled();
        await user.keyboard("{Escape}");

        await user.click(endField());
        expect(dayCell("2026-03-09")).toBeDisabled();
        expect(dayCell("2026-03-10")).toBeEnabled();
    });

    it("aggiorna il vincolo quando una delle due date cambia", async () => {
        const user = userEvent.setup();
        render(<Harness />);

        await pickDate(user, endField(), "2026-06-15");
        expect(endField()).toHaveTextContent("15/06/2026");

        await user.click(startField());
        expect(dayCell("2026-06-16")).toBeDisabled();
        expect(dayCell("2026-06-15")).toBeEnabled();
    });

    it("mostra il pulsante di pulizia solo quando almeno una data è impostata", () => {
        const { unmount } = render(<Harness />);
        expect(screen.queryByRole("button", { name: "Pulisci date" })).not.toBeInTheDocument();
        unmount();

        render(<Harness initialFrom="2026-03-01" />);
        expect(screen.getByRole("button", { name: "Pulisci date" })).toBeInTheDocument();
    });

    it("azzera entrambe le date, non solo quella impostata", async () => {
        const user = userEvent.setup();
        render(<Harness initialFrom="2026-03-01" initialTo="2026-03-31" />);

        await user.click(screen.getByRole("button", { name: "Pulisci date" }));

        expect(startField()).toHaveTextContent("Data inizio");
        expect(endField()).toHaveTextContent("Data fine");
        expect(screen.queryByRole("button", { name: "Pulisci date" })).not.toBeInTheDocument();
    });

    /** «Cancella» in fondo al calendario, come in quello del browser: toglie una data sola. */
    it("«Cancella» nel calendario toglie solo quella data", async () => {
        const user = userEvent.setup();
        render(<Harness initialFrom="2026-03-01" initialTo="2026-03-31" />);

        await user.click(endField());
        await user.click(screen.getByRole("button", { name: "Cancella" }));

        expect(endField()).toHaveTextContent("Data fine");
        expect(startField()).toHaveTextContent("01/03/2026");
    });
});
