import { PhoneLink } from "@/components/table-cells";
import type { EntityCardSlot } from "@/components/entity-card-list";
import { formatDate } from "@/lib/utils";
import type { TechnicianDto } from "@/types/dtos";
import type { SortDirection } from "@/lib/tableSort";
import type { ReactNode } from "react";

export type TechnicianColumn = {
    key: keyof TechnicianDto | "actions";
    header: string;
    className?: string;
    render: (row: TechnicianDto) => ReactNode;
    cardRender?: (row: TechnicianDto) => ReactNode;
    cardSlot?: EntityCardSlot;
    /** Il campo `sortBy` dell'API che ordina per questa colonna: con `onSortChange` l'intestazione diventa cliccabile. */
    sortKey?: string;
    defaultSortDirection?: SortDirection;
};

export const technicianColumns: TechnicianColumn[] = [
    {
        key: "id",
        sortKey: "id",
        header: "ID",
        render: (row) => row.id,
    },
    {
        key: "firstName",
        sortKey: "firstName",
        header: "Nome",
        cardSlot: "title",
        render: (row) => row.firstName,
    },
    {
        key: "lastName",
        sortKey: "lastName",
        header: "Cognome",
        cardSlot: "title",
        render: (row) => row.lastName ?? "-",
    },
    {
        key: "phoneNumber",
        header: "Telefono",
        render: (row) => row.phoneNumber ?? "-",
        cardRender: (row) => <PhoneLink value={row.phoneNumber} />,
    },
    {
        key: "vatNumber",
        header: "Partita IVA",
        render: (row) => row.vatNumber ?? "-",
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
