import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import SettlementStatePanel from "@/components/dialogs/settlement-fields";
import { interventionStatesFor, type InterventionState, type SettlementFormValues } from "@/lib/interventionStates";
import { renderWithProviders } from "@/test/render";

const initial: SettlementFormValues = {
    state: "open",
    paymentMethod: "non_paid",
    price: "",
    invoiceNumber: "",
    invoiceDate: "",
};

/** Il pannello con il suo stato, come lo tengono i dialoghi degli interventi. */
const Harness = ({
    states,
    priceLabel,
    priceMode,
}: {
    states: InterventionState[];
    priceLabel: string;
    priceMode?: "payment" | "always";
}) => {
    const [values, setValues] = useState(initial);

    return (
        <>
            <SettlementStatePanel
                values={values}
                errors={{}}
                states={states}
                priceLabel={priceLabel}
                priceMode={priceMode}
                onChange={(patch) => setValues((prev) => ({ ...prev, ...patch }))}
            />
            <output data-testid="values">{JSON.stringify(values)}</output>
        </>
    );
};

const values = () => JSON.parse(screen.getByTestId("values").textContent ?? "{}") as SettlementFormValues;

describe("SettlementStatePanel con gli stati di un intervento in laboratorio", () => {
    it("offre i cinque stati e, da aperto, solo il prezzo interno", () => {
        renderWithProviders(
            <Harness states={interventionStatesFor(false)} priceLabel="Prezzo interno" priceMode="always" />
        );

        expect(screen.getAllByRole("radio")).toHaveLength(5);
        expect(screen.getByRole("radio", { name: "Aperto" })).toBeChecked();
        expect(screen.queryByRole("radiogroup", { name: "Pagamento" })).not.toBeInTheDocument();
        expect(screen.getByLabelText(/^Prezzo interno/)).toBeInTheDocument();
    });

    it("Pagato chiede contanti o carta; il prezzo interno c'è sempre", async () => {
        renderWithProviders(
            <Harness states={interventionStatesFor(false)} priceLabel="Prezzo interno" priceMode="always" />
        );

        await userEvent.click(screen.getByRole("radio", { name: "Pagato" }));
        expect(screen.getByRole("radiogroup", { name: "Pagato con" })).toBeInTheDocument();
        expect(screen.queryByRole("radio", { name: "Fattura" })).not.toBeInTheDocument();
        expect(screen.getByLabelText(/^Prezzo interno/)).toBeInTheDocument();
        expect(screen.queryByLabelText(/^Prezzo interno.*obbligatorio/)).not.toBeInTheDocument();

        // Con contanti o carta il prezzo è obbligatorio.
        await userEvent.click(screen.getByRole("radio", { name: "Carta" }));
        expect(screen.getByLabelText(/^Prezzo interno.*obbligatorio/)).toBeInTheDocument();
    });

    it("Da fatturare ammette il pagamento con la fattura, con il prezzo facoltativo", async () => {
        renderWithProviders(
            <Harness states={interventionStatesFor(false)} priceLabel="Prezzo interno" priceMode="always" />
        );

        await userEvent.click(screen.getByRole("radio", { name: "Da fatturare" }));

        expect(screen.getByRole("radiogroup", { name: "Pagamento" })).toBeInTheDocument();
        expect(screen.getByRole("radio", { name: "Fattura" })).toBeChecked();
        expect(screen.getByLabelText(/^Prezzo interno/)).toBeInTheDocument();
        expect(screen.queryByLabelText(/^Prezzo interno.*obbligatorio/)).not.toBeInTheDocument();
    });

    it("Non dovuto non ha il prezzo interno, che torna uscendone", async () => {
        renderWithProviders(
            <Harness states={interventionStatesFor(false)} priceLabel="Prezzo interno" priceMode="always" />
        );

        await userEvent.click(screen.getByRole("radio", { name: "Non dovuto" }));
        expect(screen.queryByLabelText(/^Prezzo interno/)).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("radio", { name: "Aperto" }));
        expect(screen.getByLabelText(/^Prezzo interno/)).toBeInTheDocument();
    });

    it("Fatturato propone la data di oggi solo la prima volta e non la sovrascrive", async () => {
        renderWithProviders(
            <Harness states={interventionStatesFor(false)} priceLabel="Prezzo interno" priceMode="always" />
        );

        await userEvent.click(screen.getByRole("radio", { name: "Fatturato" }));
        const today = values().invoiceDate;
        expect(today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        expect(screen.getByLabelText(/^Numero fattura/)).toBeInTheDocument();

        await userEvent.type(screen.getByLabelText(/^Numero fattura/), "7");
        await userEvent.click(screen.getByRole("radio", { name: "Aperto" }));
        await userEvent.click(screen.getByRole("radio", { name: "Fatturato" }));

        // I valori restano nel modulo cambiando stato.
        expect(values()).toMatchObject({ invoiceNumber: "7", invoiceDate: today });
    });
});

describe("SettlementStatePanel con gli stati dell'intervento", () => {
    it("con un contratto offre solo Aperto e Completato (contratto)", () => {
        renderWithProviders(<Harness states={interventionStatesFor(true)} priceLabel="Prezzo" />);

        expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
            "Aperto",
            "Completato (contratto)",
        ]);
    });

    it("il prezzo ha l'etichetta che gli si passa", async () => {
        renderWithProviders(<Harness states={interventionStatesFor(false)} priceLabel="Prezzo" />);

        await userEvent.click(screen.getByRole("radio", { name: "Pagato" }));
        await userEvent.click(screen.getByRole("radio", { name: "Contanti" }));

        expect(screen.getByLabelText(/^Prezzo/)).toBeInTheDocument();
        expect(screen.queryByLabelText(/^Prezzo interno/)).not.toBeInTheDocument();
    });

    it("il prezzo dell'intervento non c'è senza contanti o carta, nemmeno da fatturare", async () => {
        renderWithProviders(<Harness states={interventionStatesFor(false)} priceLabel="Prezzo" />);

        expect(screen.queryByLabelText(/^Prezzo/)).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("radio", { name: "Da fatturare" }));
        expect(screen.queryByLabelText(/^Prezzo/)).not.toBeInTheDocument();
    });
});
