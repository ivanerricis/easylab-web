import type { EntityCardSlot } from "@/components/entity-card-list";
import { isCatchAllIssue } from "@/lib/issues";
import { formatDate } from "@/lib/utils";
import type { IssueDto } from "@/types/dtos";
import type { SortDirection } from "@/lib/tableSort";
import type { ReactNode } from "react";

export type IssueColumn = {
    key: keyof IssueDto | "actions";
    header: string;
    className?: string;
    render: (row: IssueDto) => ReactNode;
    cardSlot?: EntityCardSlot;
    /** Il campo `sortBy` dell'API che ordina per questa colonna: con `onSortChange` l'intestazione diventa cliccabile. */
    sortKey?: string;
    defaultSortDirection?: SortDirection;
};

export const issueColumns: IssueColumn[] = [
    {
        key: "id",
        sortKey: "id",
        header: "ID",
        render: (row) => row.id,
    },
    {
        key: "description",
        sortKey: "description",
        header: "Descrizione",
        cardSlot: "title",
        // La voce generica non ha i pulsanti di modifica ed eliminazione: senza una parola
        // qui accanto sembrerebbe un difetto dell'elenco, non una scelta.
        render: (row) =>
            isCatchAllIssue(row.description) ? (
                <span className="flex items-center gap-2">
                    {row.description}
                    <span className="rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">voce fissa</span>
                </span>
            ) : (
                row.description
            ),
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
