import EntityTable from "@/components/entity-table";
import type { RowAction } from "@/components/row-actions";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { allCustomerDevicePhoneCard } from "@/lib/phoneCards";
import type { TableSort } from "@/lib/tableSort";
import type { CustomerDeviceDto } from "@/types/dtos";
import { Users } from "lucide-react";
import type { CustomerDeviceColumn } from "./customer-device-columns";

type CustomerDevicesTableProps = {
    columns: CustomerDeviceColumn[];
    rows: CustomerDeviceDto[];
    /** Modifica ed elimina (`useCustomerDeviceRowActions`): pulsanti e menu col tasto destro. */
    getBaseRowActions: (device: CustomerDeviceDto) => RowAction[];
    onOpenCustomer: (customerId: number) => void;
    onEditDevice: (device: CustomerDeviceDto) => void;
    /** Stati di caricamento della lista: vedi `EntityTable`. */
    isInitialLoading?: boolean;
    isRefetching?: boolean;
    loadError?: string | null;
    onRetry?: () => void;
    skeletonRowCount?: number;
    /** Ordinamento dalle intestazioni e colonne nascoste: vedi `EntityTable`. */
    sort?: TableSort;
    onSortChange?: (sort: TableSort) => void;
    hiddenColumnKeys?: readonly string[];
    onColumnMove?: (key: string, toIndex: number) => void;
    /** La ricerca in vigore, per dire perché la lista è vuota: vedi `resolveEmptyListMessage`. */
    searchText?: string;
    /** Con un filtro per categoria attivo, «nessun dispositivo» non vuol dire che l'archivio è vuoto. */
    isFiltered?: boolean;
};

/**
 * L'elenco di tutti i dispositivi dei clienti. Non c'è una pagina del dispositivo: il doppio click
 * sulla riga apre la modifica, e il menu col tasto destro aggiunge «Apri cliente».
 */
const CustomerDevicesTable = ({
    columns,
    rows,
    getBaseRowActions,
    onOpenCustomer,
    onEditDevice,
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
    isFiltered,
}: CustomerDevicesTableProps) => {
    const getRowActions = (row: CustomerDeviceDto): RowAction[] => [
        {
            key: "open-customer",
            label: "Apri cliente",
            ariaLabel: `Apri il cliente del dispositivo ${row.name}`,
            icon: Users,
            onSelect: () => onOpenCustomer(row.customerId),
        },
        ...getBaseRowActions(row),
    ];

    return (
        <EntityTable
            tableKey="all-customer-devices"
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            emptyMessage={resolveEmptyListMessage({
                emptyMessage: "Nessun dispositivo disponibile.",
                searchText,
                hasActiveFilters: isFiltered,
                filteredMessage: "Nessun dispositivo in questa categoria.",
            })}
            getRowActions={getRowActions}
            onRowOpen={onEditDevice}
            phoneCard={allCustomerDevicePhoneCard}
            isInitialLoading={isInitialLoading}
            isRefetching={isRefetching}
            loadError={loadError}
            onRetry={onRetry}
            skeletonRowCount={skeletonRowCount}
            sort={sort}
            onSortChange={onSortChange}
            hiddenColumnKeys={hiddenColumnKeys}
            onColumnMove={onColumnMove}
        />
    );
};

export default CustomerDevicesTable;
