import type { EntityColumn } from "@/components/entity-table";
import { DateTimeValue, moneyColumnClassName } from "@/components/table-cells";
import { cashKindLabels, isCashIncome, isManualCashMovement } from "@/lib/cash";
import { CashReasonText } from "@/lib/cashReason";
import { cn, formatEuro } from "@/lib/utils";
import type { StatusColor } from "@/lib/statusColors";
import type { CashMovementDto, CashMovementKind } from "@/types/dtos";
import { Link } from "react-router-dom";

const empty = "-";

// Un colore per tipo, leggibile nei due temi: viola per i movimenti automatici, verde e rosso
// per quelli manuali (verde = entra, rosso = esce, come le colonne Entrata e Uscita).
const kindBadgeClassNames: Record<CashMovementKind, string> = {
    intervention: "bg-violet-500/15 text-violet-800 dark:text-violet-300",
    deposit: "bg-emerald-500/15 text-emerald-800 dark:text-emerald-300",
    withdrawal: "bg-destructive/15 text-destructive-text",
};

const cardBadgeColors: Record<CashMovementKind, StatusColor> = {
    intervention: "violet",
    deposit: "green",
    withdrawal: "red",
};

const linkClassName = "text-primary underline-offset-4 hover:underline";

const renderDescription = (row: CashMovementDto) => {
    if (isManualCashMovement(row)) {
        return <CashReasonText reason={row.reason ?? ""} />;
    }

    const targetId = row.interventionId;
    const label = `${cashKindLabels[row.kind]} #${targetId ?? row.id}`;

    return (
        <>
            {targetId != null ? (
                <Link to={`/interventions/${targetId}`} className={linkClassName}>
                    {label}
                </Link>
            ) : (
                label
            )}
            {row.customer ? <> · {row.customer}</> : null}
            {row.description ? <span className="text-muted-foreground"> — {row.description}</span> : null}
        </>
    );
};

export const getCashColumns = (): EntityColumn<CashMovementDto>[] => [
    {
        key: "occurredAt",
        header: "Data",
        cardSlot: "title",
        sortKey: "occurredAt",
        defaultSortDirection: "desc",
        hideable: false,
        className: "whitespace-nowrap",
        render: (row) => <DateTimeValue value={row.occurredAt} />,
    },
    {
        key: "kind",
        header: "Tipo",
        cardSlot: "badge",
        // Nella scheda su telefono la pillola la disegna la scheda stessa: qui solo testo e colore.
        cardRender: (row) => cashKindLabels[row.kind],
        cardBadgeColor: (row) => cardBadgeColors[row.kind],
        render: (row) => (
            <span
                className={cn(
                    "inline-flex items-center rounded-(--radius-pill) px-2 py-0.5 text-xs font-semibold",
                    kindBadgeClassNames[row.kind]
                )}
            >
                {cashKindLabels[row.kind]}
            </span>
        ),
    },
    {
        key: "description",
        header: "Descrizione / motivazione",
        cardSlot: "wide",
        className: "max-w-120 whitespace-normal",
        render: renderDescription,
    },
    {
        key: "createdBy",
        header: "Registrato da",
        // L'incasso di un intervento nasce da solo quando lo si salva come pagato: "Automatico" dice che
        // non è una voce a mano, tra parentesi chi ha fatto quel salvataggio (cioè chi ha preso i soldi).
        render: (row) =>
            row.kind === "intervention"
                ? row.createdBy
                    ? `Automatico (${row.createdBy})`
                    : "Automatico"
                : (row.createdBy ?? empty),
    },
    {
        key: "income",
        header: "Entrata",
        className: cn(moneyColumnClassName, "text-emerald-700 dark:text-emerald-400"),
        render: (row) => (isCashIncome(row) ? formatEuro(row.amount) : empty),
    },
    {
        key: "expense",
        header: "Uscita",
        className: cn(moneyColumnClassName, "text-destructive-text"),
        render: (row) => (isCashIncome(row) ? empty : formatEuro(row.amount)),
    },
    {
        key: "balance",
        header: "Saldo",
        className: cn(moneyColumnClassName, "font-medium"),
        render: (row) => formatEuro(row.balance),
    },
    {
        key: "actions",
        header: "Azioni",
        className: "text-right",
        render: () => null,
    },
];
