import EntityTable, { type EntityColumn } from "@/components/entity-table";
import FilterSelect from "@/components/filters/filter-select";
import SearchInput from "@/components/search-input";
import type { RowAction } from "@/components/row-actions";
import TablePagination from "@/components/table-pagination";
import { customerDeviceTypeLabels, customerDeviceTypeOptions } from "@/lib/customerDevices";
import { customerDevicePhoneCard } from "@/lib/phoneCards";
import { formatDate } from "@/lib/utils";
import type { CustomerDeviceDto } from "@/types/dtos";
import { Button } from "@/components/ui/button";
import { ListFilter, Plus } from "lucide-react";
import type { CustomerDevicesList } from "../hooks/useCustomerDevicesList";

/** Le colonne della tabella dei dispositivi del cliente (nella sua scheda, quindi senza il cliente). */
const customerDeviceColumns: EntityColumn<CustomerDeviceDto>[] = [
    {
        key: "name",
        header: "Nome",
        hideable: false,
        cardSlot: "title",
        render: (row) => row.name,
    },
    {
        key: "type",
        header: "Tipo",
        cardSlot: "badge",
        render: (row) => customerDeviceTypeLabels[row.type],
    },
    {
        key: "model",
        header: "Marca e modello",
        render: (row) => row.model ?? "-",
    },
    {
        key: "serialNumber",
        header: "Numero di serie",
        render: (row) => row.serialNumber ?? "-",
    },
    {
        key: "installDate",
        header: "Installato il",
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

/**
 * Il tipo dei dispositivi, accanto alle tab come il filtro per stato di interventi e contratti
 * (`InterventionsTabs` lo riceve in `devicesTab.filter`).
 */
export const CustomerDevicesTypeFilter = ({ devices }: { devices: CustomerDevicesList }) => (
    <FilterSelect
        variant="inline"
        value={devices.typeFilter}
        onValueChange={devices.setTypeFilter}
        options={customerDeviceTypeOptions}
        allOption={{ value: "all", label: "Tutti i tipi" }}
        label="Filtra i dispositivi per tipo"
        icon={ListFilter}
    />
);

/**
 * La ricerca (nome, marca e modello, numero di serie) sta sopra la tabella e non accanto alle tab:
 * sul telefono tre tab con i loro numeri, una ricerca e un menu non ci stanno su una riga.
 */
// Nel suo contenitore: diretta figlia della colonna flessibile del tab si allungava in altezza.
const CustomerDevicesSearch = ({ devices }: { devices: CustomerDevicesList }) => (
    <div className="shrink-0">
        <SearchInput
            value={devices.searchText}
            onValueChange={devices.setSearchText}
            placeholder="Cerca dispositivo..."
            label="Cerca tra i dispositivi del cliente"
            className="sm:w-64"
        />
    </div>
);

type CustomerDevicesTableProps = {
    devices: CustomerDevicesList;
    /** Modifica ed elimina (`useCustomerDeviceRowActions`): pulsanti e menu col tasto destro. */
    getRowActions: (device: CustomerDeviceDto) => RowAction[];
    onEdit: (device: CustomerDeviceDto) => void;
    /** Apre il dialogo "Nuovo dispositivo" (lo stesso del menu "Nuovo"): il pulsante compare a lista vuota. */
    onCreate: () => void;
};

/**
 * I dispositivi del cliente nella quarta tab della sua scheda, con l'impaginazione come le altre.
 * "Nuovo dispositivo" sta nel menu "Nuovo" dell'intestazione. Non c'è una pagina del dispositivo:
 * il doppio click sulla riga apre la modifica.
 */
export const CustomerDevicesTable = ({ devices, getRowActions, onEdit, onCreate }: CustomerDevicesTableProps) => (
    <>
        <CustomerDevicesSearch devices={devices} />

        <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-auto">
            <EntityTable
                tableKey="customer-devices"
                columns={customerDeviceColumns}
                rows={devices.rows}
                getRowKey={(row) => row.id}
                emptyMessage={
                    devices.isFiltered
                        ? "Nessun dispositivo corrisponde alla ricerca."
                        : "Nessun dispositivo associato a questo cliente."
                }
                getRowActions={getRowActions}
                onRowOpen={onEdit}
                phoneCard={customerDevicePhoneCard}
                isInitialLoading={devices.isInitialLoading}
                isRefetching={devices.isRefetching}
                loadError={devices.error}
                onRetry={() => void devices.reload()}
                skeletonRowCount={devices.pageSize}
            />
            {/* A lista vuota il menu "Nuovo" in alto non è il primo posto dove si guarda: l'azione sta sotto il
                messaggio. Non con un filtro che non trova niente: "Aggiungi" non sarebbe la risposta. */}
            {devices.rows.length === 0 && !devices.isFiltered && !devices.isInitialLoading && !devices.error ? (
                <div className="flex justify-center py-3">
                    <Button variant="outline" onClick={onCreate}>
                        <Plus className="size-4" />
                        Aggiungi dispositivo
                    </Button>
                </div>
            ) : null}
        </div>

        <TablePagination
            currentPage={devices.page}
            totalPages={devices.totalPages}
            totalItems={devices.totalItems}
            pageSize={devices.pageSize}
            onPageChange={devices.setPage}
            onPageSizeChange={devices.setPageSize}
            loadMore={devices.loadMore}
        />
    </>
);
