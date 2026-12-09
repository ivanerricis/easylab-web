import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import DatePickerField from "@/components/date-picker-field";
import PrintRangeDialog from "./printRangeDialog";
import { renderWithProviders } from "@/test/render";
import { pickDate } from "@/test/pickDate";

describe("PrintRangeDialog", () => {
    it("stampa l'intervallo indicato e chiude", async () => {
        const onConfirm = vi.fn();
        const onOpenChange = vi.fn();
        renderWithProviders(
            <PrintRangeDialog open onOpenChange={onOpenChange} title="Stampa report" onConfirm={onConfirm} />
        );

        const user = userEvent.setup();
        await pickDate(user, screen.getByLabelText("Da"), "2026-01-01");
        await pickDate(user, screen.getByLabelText("A"), "2026-03-31");
        await userEvent.click(screen.getByRole("button", { name: "Stampa" }));

        expect(onConfirm).toHaveBeenCalledWith({ dateFrom: "2026-01-01", dateTo: "2026-03-31" });
        expect(onOpenChange).toHaveBeenCalledWith(false);
        // Due date in mesi diversi da quello corrente: quattro menu di Radix aperti e chiusi,
        // che con tutta la suite in parallelo sforano i 5 secondi di serie.
    }, 15_000);

    it("impedisce nel selettore una fine precedente all'inizio", async () => {
        const user = userEvent.setup();
        renderWithProviders(<PrintRangeDialog open onOpenChange={() => {}} title="Stampa" onConfirm={() => {}} />);

        await pickDate(user, screen.getByLabelText("Da"), "2026-02-10");
        await user.click(screen.getByLabelText("A"));

        expect(document.querySelector('[data-day="2026-02-09"] button')).toBeDisabled();
        expect(document.querySelector('[data-day="2026-02-10"] button')).toBeEnabled();
    });

    /** Senza date si stampa tutto lo storico: può essere lungo, quindi lo si chiede prima. */
    it("senza date chiede conferma prima di stampare tutto", async () => {
        const onConfirm = vi.fn();
        renderWithProviders(<PrintRangeDialog open onOpenChange={() => {}} title="Stampa" onConfirm={onConfirm} />);

        await userEvent.click(screen.getByRole("button", { name: "Stampa" }));

        expect(onConfirm).not.toHaveBeenCalled();
        expect(screen.getByRole("dialog", { name: "Stampare tutto lo storico?" })).toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Stampa tutto" }));

        expect(onConfirm).toHaveBeenCalledWith({ dateFrom: undefined, dateTo: undefined });
    });

    it("annullando la conferma torna all'intervallo", async () => {
        const onConfirm = vi.fn();
        renderWithProviders(<PrintRangeDialog open onOpenChange={() => {}} title="Stampa" onConfirm={onConfirm} />);

        await userEvent.click(screen.getByRole("button", { name: "Stampa" }));
        await userEvent.click(screen.getByRole("button", { name: "Annulla" }));

        expect(screen.getByRole("dialog", { name: "Stampa" })).toBeInTheDocument();
        expect(onConfirm).not.toHaveBeenCalled();
    });

    it("riaprendo il dialogo le date ripartono vuote", async () => {
        const user = userEvent.setup();
        const props = { onOpenChange: () => {}, title: "Stampa", onConfirm: () => {} };
        const { rerender } = renderWithProviders(<PrintRangeDialog open {...props} />);
        await pickDate(user, screen.getByLabelText("Da"), "2026-02-01");
        expect(screen.getByLabelText("Da")).toHaveTextContent("01/02/2026");

        rerender(<PrintRangeDialog open={false} {...props} />);
        rerender(<PrintRangeDialog open {...props} />);

        expect(screen.getByLabelText("Da")).toHaveTextContent("Seleziona data");
    });
});

describe("DatePickerField", () => {
    it("mostra la data in italiano, o il segnaposto", () => {
        const { rerender } = renderWithProviders(<DatePickerField value="" onValueChange={() => {}} />);
        expect(screen.getByRole("button")).toHaveTextContent("Seleziona data");

        rerender(<DatePickerField value="2026-09-11" onValueChange={() => {}} />);
        expect(screen.getByRole("button")).toHaveTextContent("11/09/2026");
    });

    it("riporta il giorno scelto nel formato AAAA-MM-GG, senza spostamenti di fuso", async () => {
        const onValueChange = vi.fn();
        renderWithProviders(<DatePickerField value="2026-09-11" onValueChange={onValueChange} />);

        await userEvent.click(screen.getByRole("button", { name: /11\/09\/2026/ }));
        // Ancorata: in italiano "1 settembre 2026" sta anche dentro "11" e "21 settembre 2026".
        await userEvent.click(screen.getByRole("button", { name: /^martedì 1 settembre 2026$/i }));

        expect(onValueChange).toHaveBeenCalledWith("2026-09-01");
    });

    /** «Oggi» e «Cancella» in fondo, come nel calendario del browser. */
    it("«Oggi» sceglie la data di oggi; «Cancella» c'è solo se il campo può restare vuoto", async () => {
        const onValueChange = vi.fn();
        const { rerender } = renderWithProviders(<DatePickerField value="2026-09-11" onValueChange={onValueChange} />);

        await userEvent.click(screen.getByRole("button", { name: /11\/09\/2026/ }));
        expect(screen.queryByRole("button", { name: "Cancella" })).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Oggi" }));

        const today = new Date();
        const pad = (n: number) => String(n).padStart(2, "0");
        expect(onValueChange).toHaveBeenCalledWith(
            `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`
        );

        rerender(<DatePickerField value="2026-09-11" onValueChange={onValueChange} clearable />);
        await userEvent.click(screen.getByRole("button", { name: /11\/09\/2026/ }));
        await userEvent.click(screen.getByRole("button", { name: "Cancella" }));
        expect(onValueChange).toHaveBeenLastCalledWith("");
    });
});
