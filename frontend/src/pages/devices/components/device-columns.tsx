import type { EntityCardSlot } from "@/components/entity-card-list";
import { formatDate } from "@/lib/utils";
import type { DeviceDto } from "@/types/dtos";
import type { SortDirection } from "@/lib/tableSort";
import type { ReactNode } from "react";

export type DeviceColumn = {
    key: keyof DeviceDto | "actions";
    header: string;
    className?: string;
    render: (row: DeviceDto) => ReactNode;
    cardSlot?: EntityCardSlot;
    /** Il campo `sortBy` dell'API che ordina per questa colonna: con `onSortChange` l'intestazione diventa cliccabile. */
    sortKey?: string;
    defaultSortDirection?: SortDirection;
};

export const deviceColumns: DeviceColumn[] = [
    {
        key: "id",
        sortKey: "id",
        header: "ID",
        render: (row) => row.id,
    },
    {
        key: "name",
        sortKey: "name",
        header: "Nome",
        cardSlot: "title",
        render: (row) => row.name,
    },
    {
        key: "createdAt",
        sortKey: "createdAt",
        defaultSortDirection: "desc",
        header: "Creato il",
        render: (row) => formatDate(row.createdAt),
    },
    {
        key: "actions",
        header: "Azioni",
        className: "text-right",
        render: () => null,
    },
];
