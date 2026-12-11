import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const createCashMovement = vi.fn();
const updateCashMovement = vi.fn();
const getMissingCashInterventionRefs = vi.fn();

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return {
        ...errors,
        createCashMovement: (...args: unknown[]) => createCashMovement(...args),
        updateCashMovement: (...args: unknown[]) => updateCashMovement(...args),
        getMissingCashInterventionRefs: (...args: unknown[]) => getMissingCashInterventionRefs(...args),
    };
});

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));

vi.mock("sonner", () => ({ toast }));

import CashMovementDialog from "./cashMovementDialog";
import { renderWithProviders } from "@/test/render";
import type { CashMovementDto } from "@/types/dtos";

const onOpenChange = vi.fn();
const onSaved = vi.fn();

const renderDialog = (props: Partial<React.ComponentProps<typeof CashMovementDialog>> = {}) =>
    renderWithProviders(
        <CashMovementDialog
            open
            onOpenChange={onOpenChange}
            movement={null}
            initialKind="deposit"
            currentBalance={100}
            onSaved={onSaved}
            {...props}
        />
    );

const amountField = () => screen.getByLabelText(/Importo/);
const reasonField = () => screen.getByLabelText(/Motivazione/);
const saveButton = () => screen.getByRole("button", { name: "Salva" });

const withdrawal: CashMovementDto = {
    id: 7,
    kind: "withdrawal",
    amount: 30,
    occurredAt: "2026-12-02T10:45:00.000Z",
    reason: "Vetro per #1471",
    interventionId: null,
    customer: null,
    description: null,
    createdBy: "Ivan",
    balance: 70,
    createdAt: "2026-12-02T10:45:00.000Z",
    updatedAt: null,
};

beforeEach(() => {
    vi.clearAllMocks();
    getMissingCashInterventionRefs.mockResolvedValue([]);
    createCashMovement.mockResolvedValue(withdrawal);
    updateCashMovement.mockResolvedValue(withdrawal);
    onSaved.mockResolvedValue(undefined);
});

describe("CashMovementDialog", () => {
    it("il titolo segue il tipo scelto", async () => {
        renderDialog();

        expect(screen.getByText("Nuova aggiunta")).toBeInTheDocument();

        await userEvent.click(screen.getByRole("radio", { name: /Prelievo/ }));

        expect(screen.getByText("Nuovo prelievo")).toBeInTheDocument();
    });

    it("la motivazione è obbligatoria", async () => {
        renderDialog();

        await userEvent.type(amountField(), "10");
        await userEvent.click(saveButton());

        expect(await screen.findByText("La motivazione è obbligatoria")).toBeInTheDocument();
        expect(createCashMovement).not.toHaveBeenCalled();
    });

    it("un importo illeggibile o zero non si salva", async () => {
        renderDialog();

        await userEvent.type(reasonField(), "Fondo cassa");
        await userEvent.type(amountField(), "abc");
        await userEvent.click(saveButton());

        expect(await screen.findByText("Importo non valido")).toBeInTheDocument();

        await userEvent.clear(amountField());
        await userEvent.type(amountField(), "0");
        await userEvent.click(saveButton());

        expect(await screen.findByText("L'importo deve essere maggiore di zero")).toBeInTheDocument();
        expect(createCashMovement).not.toHaveBeenCalled();
    });

    it("un intervento citato che non esiste blocca il salvataggio", async () => {
        getMissingCashInterventionRefs.mockResolvedValue([9999]);
        renderDialog();

        await userEvent.type(amountField(), "10");
        await userEvent.type(reasonField(), "Ricambio per #9999");

        expect(await screen.findByText("L'intervento #9999 non esiste.")).toBeInTheDocument();
        expect(getMissingCashInterventionRefs).toHaveBeenCalledWith([9999], expect.anything());
        expect(saveButton()).toBeDisabled();
    });

    it("mostra l'anteprima con i #numero come link", async () => {
        renderDialog();

        await userEvent.type(reasonField(), "Ricambio per #1471");

        expect(await screen.findByRole("link", { name: "#1471" })).toHaveAttribute("href", "/interventions/1471");
    });

    it("un prelievo oltre i contanti in cassa blocca il salvataggio", async () => {
        renderDialog({ initialKind: "withdrawal" });

        await userEvent.type(amountField(), "150");
        await userEvent.type(reasonField(), "Versamento");

        expect(
            await screen.findByText(/Non ci sono abbastanza contanti: in cassa ci sono .*100,00/)
        ).toBeInTheDocument();
        expect(saveButton()).toBeDisabled();
    });

    it("dice com'è il saldo dopo il salvataggio", async () => {
        renderDialog();

        await userEvent.type(amountField(), "12,50");

        expect(await screen.findByText(/Dopo il salvataggio il saldo sarà .*112,50/)).toBeInTheDocument();
    });

    it("salva un'aggiunta con importo, motivazione e data", async () => {
        renderDialog();

        await userEvent.type(amountField(), "12,50");
        await userEvent.type(reasonField(), "  Fondo cassa  ");
        await userEvent.click(saveButton());

        await waitFor(() =>
            expect(createCashMovement).toHaveBeenCalledWith({
                kind: "deposit",
                amount: 12.5,
                reason: "Fondo cassa",
                occurredAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
            })
        );
        expect(onSaved).toHaveBeenCalled();
        expect(onOpenChange).toHaveBeenCalledWith(false);
        expect(toast.success).toHaveBeenCalledWith("Aggiunta registrata");
    });

    it("la modifica parte dai valori del movimento e usa PUT", async () => {
        renderDialog({ movement: withdrawal, currentBalance: 70 });

        expect(screen.getByText("Modifica prelievo")).toBeInTheDocument();
        expect(amountField()).toHaveValue("30,00");
        expect(reasonField()).toHaveValue("Vetro per #1471");

        await userEvent.clear(amountField());
        await userEvent.type(amountField(), "40");
        await userEvent.click(saveButton());

        await waitFor(() =>
            expect(updateCashMovement).toHaveBeenCalledWith(
                7,
                expect.objectContaining({ kind: "withdrawal", amount: 40, reason: "Vetro per #1471" })
            )
        );
    });

    it("nella modifica il vecchio importo non conta contro il saldo", async () => {
        // In cassa ci sono 70 dopo un prelievo da 30: portarlo a 90 lascia -20 (100 - 90 = 10 va bene, 110 no).
        renderDialog({ movement: withdrawal, currentBalance: 70 });

        await userEvent.clear(amountField());
        await userEvent.type(amountField(), "100");
        expect(await screen.findByText(/Dopo il salvataggio il saldo sarà .*0,00/)).toBeInTheDocument();
        expect(saveButton()).toBeEnabled();

        await userEvent.type(amountField(), "5");

        expect(await screen.findByText(/Non ci sono abbastanza contanti/)).toBeInTheDocument();
        expect(saveButton()).toBeDisabled();
    });

    it("un errore del server resta nel dialogo, che non si chiude", async () => {
        createCashMovement.mockRejectedValue(new Error("Non ci sono abbastanza contanti in cassa"));
        renderDialog();

        await userEvent.type(amountField(), "10");
        await userEvent.type(reasonField(), "Fondo");
        await userEvent.click(saveButton());

        const dialog = await screen.findByRole("dialog");
        expect(await within(dialog).findByText("Non ci sono abbastanza contanti in cassa")).toBeInTheDocument();
        expect(onOpenChange).not.toHaveBeenCalledWith(false);
    });

    it("il tipo è un gruppo di radio con un solo Tab stop e le frecce per cambiare voce", async () => {
        renderDialog();
        const deposit = screen.getByRole("radio", { name: /Aggiunta/ });
        const withdrawalRadio = screen.getByRole("radio", { name: /Prelievo/ });

        expect(screen.getByRole("radiogroup", { name: "Tipo di movimento" })).toBeInTheDocument();
        // Solo la voce scelta è raggiungibile con Tab (tabindex roving).
        expect(deposit).toHaveAttribute("tabindex", "0");
        expect(withdrawalRadio).toHaveAttribute("tabindex", "-1");

        deposit.focus();
        // Radix sposta il focus in un timeout e sceglie la voce solo se il tasto è ancora premuto:
        // lo si tiene premuto finché il focus non è arrivato, come fa chi usa la tastiera davvero.
        await userEvent.keyboard("{ArrowRight>}");
        await waitFor(() => expect(withdrawalRadio).toBeChecked());
        await userEvent.keyboard("{/ArrowRight}");
        expect(withdrawalRadio).toHaveFocus();
        expect(screen.getByText("Nuovo prelievo")).toBeInTheDocument();

        await userEvent.keyboard("{ArrowLeft>}");
        await waitFor(() => expect(deposit).toBeChecked());
        await userEvent.keyboard("{/ArrowLeft}");
    });

    it("l'errore su data e ora è collegato ai due campi", async () => {
        renderDialog();

        await userEvent.type(amountField(), "10");
        await userEvent.type(reasonField(), "Fondo cassa");
        await userEvent.clear(screen.getByRole("combobox", { name: /Ora/ }));
        await userEvent.click(saveButton());

        const error = await screen.findByText("Scegli data e ora");

        for (const field of [
            screen.getByRole("combobox", { name: /Ora/ }),
            screen.getByRole("button", { name: /Data/ }),
        ]) {
            expect(field).toHaveAttribute("aria-invalid", "true");
            expect(field).toHaveAttribute("aria-describedby", error.id);
        }

        // Correggendo l'ora l'errore sparisce da entrambi i campi.
        await userEvent.type(screen.getByRole("combobox", { name: /Ora/ }), "10:30");
        // Il campo conferma il valore quando perde il focus.
        await userEvent.tab();

        expect(screen.queryByText("Scegli data e ora")).not.toBeInTheDocument();
        expect(screen.getByRole("combobox", { name: /Ora/ })).not.toHaveAttribute("aria-invalid");
    });
});
