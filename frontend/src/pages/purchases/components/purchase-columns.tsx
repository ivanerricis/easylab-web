import CustomerLink from "@/components/customer-link";
import type { EntityColumn } from "@/components/entity-table";
import { DateTimeValue } from "@/components/table-cells";
import { formatDateTime } from "@/lib/utils";
import type { PurchaseItemDto } from "@/types/dtos";
import type { PurchaseView } from "@/lib/api";

/** Il segnaposto delle colonne per un valore assente: lo stesso delle altre liste. */
const empty = "-";

const formatRemoved = (row: PurchaseItemDto) =>
    `Tolta${row.removedBy ? ` da ${row.removedBy}` : ""}${row.removedAt ? ` il ${formatDateTime(row.removedAt)}` : ""}`;

/**
 * Le colonne della lista. Nello storico il materiale è barrato e si aggiunge «Tolta» (chi e quando);
 * «Aggiunto» resta, perché dice anche da quanto la voce era in lista.
 */
export const getPurchaseColumns = (view: PurchaseView): EntityColumn<PurchaseItemDto>[] => {
    const isHistory = view === "history";

    return [
        {
            key: "material",
            header: "Materiale",
            cardSlot: "title",
            sortKey: "material",
            hideable: false,
            render: (row) => (
                <span className={isHistory ? "text-muted-foreground line-through" : "font-medium"}>{row.material}</span>
            ),
        },
        {
            key: "quantity",
            header: "Quantità",
            cardSlot: "badge",
            sortKey: "quantity",
            defaultSortDirection: "desc",
            className: "tabular-nums",
            cardRender: (row) => `${row.quantity} pz`,
            render: (row) => row.quantity,
        },
        {
            key: "customer",
            header: "Cliente",
            sortKey: "customer",
            render: (row) =>
                row.customerId != null && row.customer ? (
                    <CustomerLink customerId={row.customerId} name={row.customer} tone="inherit" />
                ) : (
                    empty
                ),
        },
        {
            key: "note",
            header: "Note",
            cardSlot: "wide",
            className: "max-w-80 whitespace-normal",
            render: (row) => row.note ?? empty,
        },
        {
            key: "createdBy",
            header: "Aggiunto da",
            render: (row) => row.createdBy ?? empty,
        },
        {
            key: "createdAt",
            header: "Aggiunto il",
            sortKey: "createdAt",
            defaultSortDirection: "desc",
            render: (row) => <DateTimeValue value={row.createdAt} />,
        },
        ...(isHistory
            ? [
                  {
                      key: "removed",
                      header: "Tolta",
                      sortKey: "removedAt",
                      defaultSortDirection: "desc" as const,
                      cardSlot: "wide" as const,
                      render: formatRemoved,
                  },
              ]
            : []),
        {
            key: "actions",
            header: "Azioni",
            className: "text-right",
            render: () => null,
        },
    ];
};
