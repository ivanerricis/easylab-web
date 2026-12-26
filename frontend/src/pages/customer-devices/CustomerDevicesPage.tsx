import ColumnVisibilityMenu from "@/components/column-visibility-menu";
import CreateEntityButton from "@/components/create-entity-button";
import CreateCustomerDeviceDialog, {
    type CustomerDeviceSubmitValues,
} from "@/components/dialogs/create/createCustomerDeviceDialog";
import PageHeader from "@/components/page-header";
import TablePagination from "@/components/table-pagination";
import { useColumnOrder } from "@/hooks/useColumnOrder";
import { useCustomerDeviceRowActions } from "@/hooks/useCustomerDeviceRowActions";
import { useHiddenColumns } from "@/hooks/useHiddenColumns";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { listUrlParams, readEnumParam, useListUrlState, useUrlSearchText } from "@/hooks/useListUrlState";
import { usePageShortcut } from "@/hooks/usePageShortcut";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { createCustomerDevice } from "@/lib/api";
import { customerDeviceTypeOptions } from "@/lib/customerDevices";
import { entityPaths } from "@/lib/entityPaths";
import { formatSortOption, parseSortOption, type TableSort } from "@/lib/tableSort";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { customerDeviceColumns } from "./components/customer-device-columns";
import CustomerDevicesFilters from "./components/customer-devices-filters";
import CustomerDevicesTable from "./components/customer-devices-table";
import {
    customerDeviceSortOptions,
    DEFAULT_CUSTOMER_DEVICE_SORT_OPTION,
    type CustomerDeviceCategoryFilter,
    type CustomerDeviceSortOption,
} from "./components/types";
import { useAllCustomerDevicesRows } from "./hooks/useAllCustomerDevicesRows";

const categoryFilters: CustomerDeviceCategoryFilter[] = ["all", ...customerDeviceTypeOptions.map((o) => o.value)];
const sortOptionValues = customerDeviceSortOptions.map((option) => option.value);

/** Tutti i dispositivi di tutti i clienti, con filtro per categoria: la scheda del cliente mostra solo i suoi. */
const CustomerDevicesPage = () => {
    const navigate = useNavigate();
    const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
    usePageShortcut("n", () => setIsCreateDialogOpen(true));
    // Ricerca, categoria, ordinamento e pagina stanno nell'indirizzo: vedi `useListUrlState`.
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    const sortOption = readEnumParam(
        searchParams,
        listUrlParams.sort,
        sortOptionValues,
        DEFAULT_CUSTOMER_DEVICE_SORT_OPTION
    );
    const category = readEnumParam(searchParams, "category", categoryFilters, "all");
    const committedSearchText = searchParams.get(listUrlParams.search) ?? "";
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ [listUrlParams.search]: value })
    );
    const [pageSize, setStoredPageSize] = useTableRowsPerPage("all-customer-devices");
    // Con «Tutte» (e sul telefono) le righe si accumulano invece di cambiare pagina: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage, {
        onPhone: true,
    });
    const { hiddenColumnKeys, setColumnVisible, showAllColumns } = useHiddenColumns(
        "all-customer-devices",
        customerDeviceColumns
    );
    const { orderedColumns, moveColumn, moveColumnBy, resetColumnOrder, isCustomOrder } = useColumnOrder(
        "all-customer-devices",
        customerDeviceColumns
    );
    const {
        deviceRows,
        totalItems,
        totalPages,
        isLoading,
        isInitialLoading,
        isRefetching,
        loadError,
        loadDevices,
        loadMore,
    } = useAllCustomerDevicesRows({
        searchText: committedSearchText,
        category,
        sortOption,
        currentPage: fetchPage,
        pageSize: fetchPageSize,
        onPageOutOfRange: setCurrentPage,
        accumulate,
    });
    // Il nome del cliente nel dialogo di modifica viene dalla riga: qui non c'è un cliente solo.
    const deviceActions = useCustomerDeviceRowActions({ onChanged: () => loadDevices() });

    const handleSortOptionChange = (value: CustomerDeviceSortOption) =>
        updateParams({ [listUrlParams.sort]: value === DEFAULT_CUSTOMER_DEVICE_SORT_OPTION ? null : value });

    const handleCategoryChange = (value: CustomerDeviceCategoryFilter) =>
        updateParams({ category: value === "all" ? null : value });

    // Dalle intestazioni arrivano solo le coppie campo/verso che le colonne dichiarano, e sono
    // tutte fra le opzioni del menu: il cast non allarga niente.
    const handleTableSortChange = (nextSort: TableSort) =>
        handleSortOptionChange(formatSortOption(nextSort) as CustomerDeviceSortOption);

    const setPageSize = (nextPageSize: typeof pageSize) => {
        setStoredPageSize(nextPageSize);
        resetPage();
    };

    const handleCreateDevice = async ({ customerId, ...values }: CustomerDeviceSubmitValues) => {
        if (customerId == null) {
            throw new Error("Seleziona il cliente.");
        }

        await createCustomerDevice({ ...values, customerId });
        void loadDevices();
    };

    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <PageHeader
                title="Dispositivi"
                action={
                    <CreateEntityButton
                        label="Nuovo dispositivo"
                        shortcut="n"
                        onClick={() => setIsCreateDialogOpen(true)}
                    />
                }
            />

            {isCreateDialogOpen && (
                <CreateCustomerDeviceDialog
                    open={isCreateDialogOpen}
                    onOpenChange={setIsCreateDialogOpen}
                    askCustomer
                    onSubmit={handleCreateDevice}
                />
            )}

            {deviceActions.dialogs}

            <CustomerDevicesFilters
                searchText={searchText}
                onSearchTextChange={setSearchText}
                category={category}
                onCategoryChange={handleCategoryChange}
                sortOption={sortOption}
                onSortOptionChange={handleSortOptionChange}
                columnsMenu={
                    <ColumnVisibilityMenu
                        columns={orderedColumns}
                        hiddenColumnKeys={hiddenColumnKeys}
                        onColumnVisibleChange={setColumnVisible}
                        onShowAll={showAllColumns}
                        onColumnMoveBy={moveColumnBy}
                        onResetOrder={resetColumnOrder}
                        isCustomOrder={isCustomOrder}
                    />
                }
                onRefresh={loadDevices}
                isRefreshing={isLoading}
            />

            <div className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-y-auto">
                    <CustomerDevicesTable
                        isInitialLoading={isInitialLoading}
                        isRefetching={isRefetching}
                        loadError={loadError}
                        onRetry={() => void loadDevices()}
                        skeletonRowCount={pageSize}
                        columns={orderedColumns}
                        onColumnMove={moveColumn}
                        sort={parseSortOption(sortOption)}
                        onSortChange={handleTableSortChange}
                        hiddenColumnKeys={hiddenColumnKeys}
                        searchText={committedSearchText}
                        isFiltered={category !== "all"}
                        rows={deviceRows}
                        getBaseRowActions={deviceActions.getRowActions}
                        onEditDevice={deviceActions.openEdit}
                        onOpenCustomer={(customerId) => navigate(entityPaths.customer(customerId))}
                    />
                </div>
                <TablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    loadMore={loadMore}
                    onPageSizeChange={setPageSize}
                />
            </div>
        </div>
    );
};

export default CustomerDevicesPage;
