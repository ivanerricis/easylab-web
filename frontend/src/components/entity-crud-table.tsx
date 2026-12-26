import EntityTable, { type EntityColumn } from "@/components/entity-table";
import { useColumnOrder } from "@/hooks/useColumnOrder";
import type { RowAction } from "@/components/row-actions";
import type { PhoneCard } from "@/lib/phoneCards";
import type { TableSort } from "@/lib/tableSort";
import { Pencil, Trash2 } from "lucide-react";
import { useNavigate } from "react-router-dom";

type EntityCrudTableProps<TRow extends { id: number }> = {
    tableKey: string;
    columns: EntityColumn<TRow>[];
    rows: TRow[];
    emptyMessage: string;
    /**
     * Il nome dell'entità al singolare, usato solo per le etichette di accessibilità
     * ("Modifica tecnico 12"): sono l'unico testo che cambia fra un'entità e l'altra qui
     * dentro, ed è testo che va detto per esteso perché chi usa uno screen reader sente il
     * pulsante fuori dal contesto della riga.
     */
    entityLabel: string;
    /**
     * L'indirizzo della scheda di una riga. Presente solo per le entità che ne hanno una
     * (tecnici, collaboratori): un indirizzo e non una funzione da chiamare, perché "Apri" è
     * un link (vedi `OpenEntityButton`).
     */
    getOpenPath?: (id: number) => string;
    /**
     * Righe che non si possono modificare né eliminare: i pulsanti spariscono invece di
     * restare lì a raccogliere un rifiuto del server. "Apri", quando c'è, resta.
     */
    isRowLocked?: (row: TRow) => boolean;
    onEdit: (id: number) => void;
    onDelete: (row: TRow) => void;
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
    /** L'ordinamento in vigore e come cambiarlo: le colonne con `sortKey` diventano intestazioni cliccabili. */
    sort?: TableSort;
    onSortChange?: (sort: TableSort) => void;
    /** La scheda corta sul telefono: vedi `EntityTable`. */
    phoneCard?: (row: TRow) => PhoneCard;
};

/**
 * La tabella delle entità di anagrafica, con i tre pulsanti di riga.
 *
 * `EntityTable` aveva già unificato la tabella vera e propria, ma i pulsanti erano rimasti
 * al chiamante — scelta giusta allora, perché clienti e report ne hanno di davvero diversi.
 * Le quattro anagrafiche (tecnici, collaboratori, dispositivi, difetti) però avevano gli
 * stessi tre, in quattro copie identiche a meno del nome nell'`aria-label`, del `tableKey` e
 * del messaggio di lista vuota. Quelle quattro copie sono questo file; report, interventi e
 * clienti continuano a passare da `EntityTable` con i propri.
 */
const EntityCrudTable = <TRow extends { id: number }>({
    tableKey,
    columns,
    rows,
    emptyMessage,
    entityLabel,
    getOpenPath,
    onDelete,
    onEdit,
    isRowLocked,
    isInitialLoading,
    isRefetching,
    loadError,
    onRetry,
    skeletonRowCount,
    sort,
    onSortChange,
    phoneCard,
}: EntityCrudTableProps<TRow>) => {
    const navigate = useNavigate();
    // Senza menu "Colonne" qui l'ordine si cambia solo trascinando le intestazioni.
    const { orderedColumns, moveColumn } = useColumnOrder(tableKey, columns);

    const getRowActions = (row: TRow): RowAction[] =>
        isRowLocked?.(row)
            ? []
            : [
                  {
                      key: "edit",
                      label: "Modifica",
                      ariaLabel: `Modifica ${entityLabel} ${row.id}`,
                      icon: Pencil,
                      onSelect: () => onEdit(row.id),
                  },
                  {
                      key: "delete",
                      label: "Elimina",
                      ariaLabel: `Elimina ${entityLabel} ${row.id}`,
                      icon: Trash2,
                      variant: "destructive",
                      onSelect: () => onDelete(row),
                  },
              ];

    return (
        <EntityTable
            tableKey={tableKey}
            columns={orderedColumns}
            onColumnMove={moveColumn}
            rows={rows}
            getRowKey={(row) => row.id}
            emptyMessage={emptyMessage}
            getRowActions={getRowActions}
            // Il doppio click sulla riga apriva la scheda su report e interventi ma non qui,
            // perché questo componente non inoltrava `onRowOpen`: lo stesso gesto funzionava su
            // due tabelle su sette. Resta un'aggiunta per il mouse — da tastiera la scheda si
            // apre con il pulsante "Apri", che c'è esattamente quando c'è `getOpenPath`.
            onRowOpen={getOpenPath ? (row) => void navigate(getOpenPath(row.id)) : undefined}
            isInitialLoading={isInitialLoading}
            isRefetching={isRefetching}
            loadError={loadError}
            onRetry={onRetry}
            skeletonRowCount={skeletonRowCount}
            sort={sort}
            onSortChange={onSortChange}
            phoneCard={phoneCard}
        />
    );
};

export default EntityCrudTable;
