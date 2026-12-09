import type { CashMovementDto, CashMovementKind } from "@/types/dtos";

export const cashKindLabels: Record<CashMovementKind, string> = {
    report: "Report",
    intervention: "Intervento",
    deposit: "Aggiunta",
    withdrawal: "Prelievo",
};

/** Report e interventi entrano da soli; solo aggiunte e prelievi si modificano dalla Cassa. */
export const isManualCashMovement = (movement: Pick<CashMovementDto, "kind">) =>
    movement.kind === "deposit" || movement.kind === "withdrawal";

/** Tutto entra in cassa tranne il prelievo. */
export const isCashIncome = (movement: Pick<CashMovementDto, "kind">) => movement.kind !== "withdrawal";
