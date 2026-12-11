import { PhoneLink } from "@/components/table-cells";
import type { EntityColumn } from "@/components/entity-table";
import EmailLink from "./email-link";
import { formatProviderContact } from "@/lib/providers";
import { formatDate } from "@/lib/utils";
import type { ProviderDto } from "@/types/dtos";

export const providerColumns: EntityColumn<ProviderDto>[] = [
    {
        key: "id",
        sortKey: "id",
        header: "ID",
        render: (row) => row.id,
    },
    {
        key: "providerName",
        sortKey: "providerName",
        header: "Fornitore",
        cardSlot: "title",
        hideable: false,
        render: (row) => row.providerName,
    },
    {
        key: "contact",
        header: "Referente",
        render: (row) => formatProviderContact(row),
    },
    {
        key: "email",
        header: "Email",
        render: (row) => <EmailLink value={row.email} />,
    },
    {
        key: "phoneNumber",
        header: "Telefono",
        render: (row) => row.phoneNumber,
        cardRender: (row) => <PhoneLink value={row.phoneNumber} />,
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
