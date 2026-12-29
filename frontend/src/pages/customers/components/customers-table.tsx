import { customerPhoneCard } from "@/lib/phoneCards";
import EntityTable from "@/components/entity-table";
import { formatCustomerName } from "@/lib/customers";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { useIsMobile } from "@/hooks/use-mobile";
import { PHONE_BREAKPOINT } from "@/lib/phoneHeader";
import type { TableSort } from "@/lib/tableSort";
import type { RowAction } from "@/components/row-actions";
import type { CustomerDto } from "@/types/dtos";
import { HardHat, Pencil, Printer, Trash2 } from "lucide-react";
import type { CustomerColumn } from "./customer-columns";

type CustomersTableProps = {
    columns: CustomerColumn[];
    rows: CustomerDto[];
    onOpenCustomer: (id: number) => void;
    onPrintCustomer: (id: number) => void;
    onEditCustomer: (id: number) => void;
    onDeleteCustomer: (customer: CustomerDto) => void;
    /** Solo sul telefono, nello swipe e nei tre puntini: su computer si parte dalla scheda del cliente. */
    onCreateIntervention: (customer: CustomerDto) => void;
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
    /** La ricerca in vigore, per dire perché la lista è vuota: vedi `resolveEmptyListMessage`. */
    searchText?: string;
};

/**
 * Il cliente come lo legge uno screen reader nelle azioni di riga: il nome, non il numero. Con un
 * nome vuoto (non dovrebbe succedere) si ripiega sull'ID, così l'etichetta non resta mai senza
 * un riferimento.
 */
const customerLabel = (row: CustomerDto) => formatCustomerName(row).trim() || String(row.id);

const CustomersTable = ({
    columns,
    rows,
    onOpenCustomer,
    onPrintCustomer,
    onEditCustomer,
    onDeleteCustomer,
    onCreateIntervention,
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
}: CustomersTableProps) => {
    const isPhone = useIsMobile(PHONE_BREAKPOINT);
    const getRowActions = (row: CustomerDto): RowAction[] => [
        ...(isPhone
            ? [
                  {
                      key: "new-intervention",
                      label: "Nuovo intervento",
                      ariaLabel: `Nuovo intervento per ${customerLabel(row)}`,
                      icon: HardHat,
                      onSelect: () => onCreateIntervention(row),
                  },
              ]
            : []),
        {
            key: "print",
            label: "Stampa resoconto",
            ariaLabel: `Stampa resoconto cliente ${customerLabel(row)}`,
            icon: Printer,
            tone: "print",
            onSelect: () => onPrintCustomer(row.id),
        },
        {
            key: "edit",
            label: "Modifica",
            ariaLabel: `Modifica cliente ${customerLabel(row)}`,
            icon: Pencil,
            onSelect: () => onEditCustomer(row.id),
        },
        {
            key: "delete",
            label: "Elimina",
            ariaLabel: `Elimina cliente ${customerLabel(row)}`,
            icon: Trash2,
            variant: "destructive",
            onSelect: () => onDeleteCustomer(row),
        },
    ];

    return (
        <EntityTable
            tableKey="customers"
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            emptyMessage={resolveEmptyListMessage({ emptyMessage: "Nessun cliente disponibile.", searchText })}
            getRowActions={getRowActions}
            onRowOpen={(row) => onOpenCustomer(row.id)}
            isInitialLoading={isInitialLoading}
            isRefetching={isRefetching}
            loadError={loadError}
            onRetry={onRetry}
            skeletonRowCount={skeletonRowCount}
            sort={sort}
            onSortChange={onSortChange}
            hiddenColumnKeys={hiddenColumnKeys}
            onColumnMove={onColumnMove}
            phoneCard={customerPhoneCard}
            phoneSwipe={{ left: "new-intervention", right: "call" }}
        />
    );
};

export default CustomersTable;
