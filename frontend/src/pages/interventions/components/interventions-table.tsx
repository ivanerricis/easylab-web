import { interventionDayGroup, interventionOfDayPhoneCard, interventionPhoneCard } from "@/lib/phoneCards";
import EntityTable from "@/components/entity-table";
import { Button } from "@/components/ui/button";
import { FilterX } from "lucide-react";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import type { TableSort } from "@/lib/tableSort";
import { getInterventionRowColor } from "@/lib/interventions";
import type { InterventionDto } from "@/types/dtos";
import type { RowAction } from "@/components/row-actions";
import type { InterventionColumn } from "./intervention-columns";

type InterventionsTableProps = {
    columns: InterventionColumn[];
    rows: InterventionDto[];
    onOpenIntervention: (id: number) => void;
    /** I pulsanti di riga: vedi `useInterventionRowActions`, condiviso con le schede. */
    getRowActions: (intervention: InterventionDto) => RowAction[];
    /** Stati di caricamento della lista: vedi `EntityTable`. */
    isInitialLoading?: boolean;
    isRefetching?: boolean;
    /**
     * L'ultimo caricamento fallito e come riprovarlo: senza righe la tabella mostra l'errore
     * con "Riprova" invece del messaggio di lista vuota. Vedi `loadError` in `EntityTable`.
     */
    loadError?: string | null;
    onRetry?: () => void;
    skeletonRowCount?: number;
    /** Ordinamento dalle intestazioni e colonne nascoste: vedi `EntityTable`. */
    sort?: TableSort;
    onSortChange?: (sort: TableSort) => void;
    hiddenColumnKeys?: readonly string[];
    /** Riordino delle colonne trascinando l'intestazione: vedi `EntityTable`. */
    onColumnMove?: (key: string, toIndex: number) => void;
    /**
     * Ricerca e filtri in vigore, per dire perché la lista è vuota: vedi
     * `resolveEmptyListMessage`.
     */
    searchText?: string;
    hasActiveFilters?: boolean;
    /** Toglie ricerca e filtri: se c'è, con la lista vuota per colpa dei filtri compare "Azzera filtri". */
    onResetFilters?: () => void;
    /** La chiave delle preferenze della tabella: la vista laboratorio ha la sua. */
    tableKey?: string;
};

// Sfondo e testo li decide index.css in base a data-status-color e all'intensità scelta
// in Impostazioni > Tema; la cella azioni torna a bg-card/text-foreground per non
// colorare le icone dei pulsanti. La regola del colore sta in lib/interventions,
// condivisa con le altre liste di interventi.

const InterventionsTable = ({
    columns,
    rows,
    onOpenIntervention,
    getRowActions,
    isInitialLoading,
    isRefetching,
    loadError,
    onRetry,
    skeletonRowCount,
    sort,
    onSortChange,
    hiddenColumnKeys,
    onColumnMove,
    searchText,
    hasActiveFilters,
    onResetFilters,
    tableKey = "interventions",
}: InterventionsTableProps) => {
    // Il pulsante sta sotto la tabella e non nella cella del messaggio: `EntityTable` accetta solo
    // testo come messaggio di lista vuota. Solo a caricamento finito e senza errore, altrimenti
    // lampeggerebbe durante ogni ricarica di una lista ancora vuota.
    const showResetFilters =
        onResetFilters !== undefined &&
        (hasActiveFilters || (searchText ?? "").trim() !== "") &&
        rows.length === 0 &&
        !isInitialLoading &&
        !isRefetching &&
        !loadError;

    return (
        <>
            <EntityTable
                tableKey={tableKey}
                columns={columns}
                rows={rows}
                getRowKey={(row) => row.id}
                emptyMessage={resolveEmptyListMessage({
                    emptyMessage: "Nessun intervento disponibile.",
                    searchText,
                    hasActiveFilters,
                    filteredMessage: "Nessun intervento corrisponde ai filtri.",
                })}
                getRowActions={getRowActions}
                getRowStatusColor={(row) => getInterventionRowColor(row)}
                onRowOpen={(row) => onOpenIntervention(row.id)}
                isInitialLoading={isInitialLoading}
                isRefetching={isRefetching}
                loadError={loadError}
                onRetry={onRetry}
                skeletonRowCount={skeletonRowCount}
                sort={sort}
                onSortChange={onSortChange}
                hiddenColumnKeys={hiddenColumnKeys}
                onColumnMove={onColumnMove}
                phoneCard={sort?.key === "interventionDate" ? interventionOfDayPhoneCard : interventionPhoneCard}
                getPhoneGroupLabel={interventionDayGroup(sort?.key)}
                phoneSwipe={{ left: "status", right: "call" }}
            />
            {showResetFilters ? (
                <div className="flex justify-center py-3">
                    <Button variant="outline" onClick={onResetFilters}>
                        <FilterX className="size-4" />
                        Azzera filtri
                    </Button>
                </div>
            ) : null}
        </>
    );
};

export default InterventionsTable;
