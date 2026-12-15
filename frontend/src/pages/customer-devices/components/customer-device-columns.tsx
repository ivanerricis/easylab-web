import type { EntityColumn } from "@/components/entity-table";
import CustomerLink from "@/components/customer-link";
import { customerDeviceTypeIcons, customerDeviceTypeLabels } from "@/lib/customerDevices";
import { formatDate } from "@/lib/utils";
import type { CustomerDeviceDto } from "@/types/dtos";

// Le proprietà di `EntityColumn` (ordinamento, visibilità), con la chiave ristretta ai campi
// di questa entità.
export type CustomerDeviceColumn = Omit<EntityColumn<CustomerDeviceDto>, "key"> & {
    key: keyof CustomerDeviceDto | "actions";
};

export const customerDeviceColumns: CustomerDeviceColumn[] = [
    {
        key: "type",
        header: "Categoria",
        sortKey: "type",
        cardSlot: "badge",
        render: (row) => {
            const Icon = customerDeviceTypeIcons[row.type];

            return (
                <span className="inline-flex items-center gap-2">
                    <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    {customerDeviceTypeLabels[row.type]}
                </span>
            );
        },
    },
    {
        key: "name",
        header: "Nome",
        sortKey: "name",
        hideable: false,
        cardSlot: "title",
        render: (row) => row.name,
    },
    {
        key: "customerName",
        header: "Cliente",
        sortKey: "customer",
        hideable: false,
        render: (row) =>
            row.customerName ? <CustomerLink customerId={row.customerId} name={row.customerName} /> : "-",
    },
    {
        key: "model",
        header: "Marca e modello",
        sortKey: "model",
        render: (row) => row.model ?? "-",
    },
    {
        key: "serialNumber",
        header: "Numero di serie",
        sortKey: "serialNumber",
        render: (row) => row.serialNumber ?? "-",
    },
    {
        key: "installDate",
        header: "Installato il",
        sortKey: "installDate",
        render: (row) => (row.installDate ? formatDate(row.installDate) : "-"),
    },
    {
        key: "note",
        header: "Note",
        cardSlot: "wide",
        render: (row) => row.note ?? "-",
    },
    {
        key: "actions",
        header: "Azioni",
        className: "text-right",
        render: () => null,
    },
];
