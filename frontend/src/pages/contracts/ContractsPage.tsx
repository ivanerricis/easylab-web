import { contractPhoneCard } from "@/lib/phoneCards";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { contractStatusColor } from "@/lib/contracts";
import ColumnVisibilityMenu from "@/components/column-visibility-menu";
import CreateEntityButton from "@/components/create-entity-button";
import CreateContractDialog, { type ContractSubmitValues } from "@/components/dialogs/create/createContractDialog";
import EntityTable from "@/components/entity-table";
import PageHeader from "@/components/page-header";
import TablePagination from "@/components/table-pagination";
import { contractLegend } from "@/lib/statusLegends";
import { useColumnOrder } from "@/hooks/useColumnOrder";
import { useHiddenColumns } from "@/hooks/useHiddenColumns";
import { listUrlParams, readEnumParam, useListUrlState, useUrlSearchText } from "@/hooks/useListUrlState";
import { usePageShortcut } from "@/hooks/usePageShortcut";
import { useContractRowActions } from "@/hooks/useContractRowActions";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { createContract } from "@/lib/api";
import { toContractCreatePayload } from "@/lib/contractForm";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { entityPaths } from "@/lib/entityPaths";
import { formatSortOption, parseSortOption, type TableSort } from "@/lib/tableSort";
import { useContractListDefaults } from "@/hooks/useContractListDefaults";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { contractColumns } from "./components/contract-columns";
import ContractsFilters from "./components/contracts-filters";
import {
    contractSortOptions,
    contractStatusFilters,
    contractTypeFilters,
    DEFAULT_CONTRACT_SORT_OPTION,
    type ContractSortOption,
    type ContractStatusFilter,
    type ContractTypeFilter,
} from "./components/types";
import { useContractsRows } from "./hooks/useContractsRows";

const sortOptionValues = contractSortOptions.map((option) => option.value);

const ContractsPage = () => {
    const navigate = useNavigate();
    const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
    usePageShortcut("n", () => setIsCreateDialogOpen(true));
    // Filtri, ordinamento, ricerca e pagina stanno nell'indirizzo: vedi `useListUrlState`.
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    // I filtri con cui si apre l'elenco li sceglie l'utente (Impostazioni → Elenchi): un parametro
    // dell'indirizzo li batte sempre, l'assenza del parametro vale il predefinito.
    const { defaults } = useContractListDefaults();
    const defaultTypeFilter: ContractTypeFilter = defaults.type ?? "all";
    const defaultStatusFilter: ContractStatusFilter = defaults.status ?? "all";
    const defaultSortOption: ContractSortOption = defaults.sort ?? DEFAULT_CONTRACT_SORT_OPTION;
    const typeFilter = readEnumParam(searchParams, "type", contractTypeFilters, defaultTypeFilter);
    const statusFilter = readEnumParam(searchParams, "status", contractStatusFilters, defaultStatusFilter);
    const sortOption = readEnumParam(searchParams, listUrlParams.sort, sortOptionValues, defaultSortOption);
    const committedSearchText = searchParams.get(listUrlParams.search) ?? "";
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ [listUrlParams.search]: value })
    );
    const [pageSize, setStoredPageSize] = useTableRowsPerPage("contracts");
    // Con «Tutte» (e sul telefono) le righe si accumulano invece di cambiare pagina: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage, {
        onPhone: true,
    });
    const { hiddenColumnKeys, setColumnVisible, showAllColumns } = useHiddenColumns("contracts", contractColumns);
    // L'ordine delle colonne vale per tabella e menu insieme: entrambi ricevono `orderedColumns`.
    const { orderedColumns, moveColumn, moveColumnBy, resetColumnOrder, isCustomOrder } = useColumnOrder(
        "contracts",
        contractColumns
    );
    const {
        contractRows,
        totalItems,
        totalPages,
        isLoading,
        isInitialLoading,
        isRefetching,
        loadError,
        loadContracts,
        loadMore,
    } = useContractsRows({
        searchText: committedSearchText,
        typeFilter,
        statusFilter,
        sortOption,
        currentPage: fetchPage,
        pageSize: fetchPageSize,
        onPageOutOfRange: setCurrentPage,
        accumulate,
    });
    // Modifica, stampa ed eliminazione sono le stesse delle schede di cliente e fornitore.
    const { getRowActions, dialogs: rowActionDialogs } = useContractRowActions({ onChanged: loadContracts });

    const handleSortOptionChange = (value: ContractSortOption) =>
        updateParams({ [listUrlParams.sort]: value === defaultSortOption ? null : value });

    // Dalle intestazioni arrivano solo le coppie campo/verso che le colonne dichiarano, e sono
    // tutte fra le opzioni del menu: il cast non allarga niente.
    const handleTableSortChange = (nextSort: TableSort) =>
        handleSortOptionChange(formatSortOption(nextSort) as ContractSortOption);

    const setPageSize = (nextPageSize: typeof pageSize) => {
        setStoredPageSize(nextPageSize);
        resetPage();
    };

    const handleCreateContract = async (values: ContractSubmitValues) => {
        await createContract(toContractCreatePayload(values));
        void loadContracts();
    };

    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <PageHeader
                title="Contratti"
                action={
                    <CreateEntityButton
                        className="max-sm:hidden"
                        label="Crea contratto"
                        shortcut="n"
                        onClick={() => setIsCreateDialogOpen(true)}
                    />
                }
            />

            {isCreateDialogOpen ? (
                <CreateContractDialog
                    open={isCreateDialogOpen}
                    onOpenChange={setIsCreateDialogOpen}
                    onSubmit={handleCreateContract}
                />
            ) : null}

            {rowActionDialogs}

            <ContractsFilters
                searchText={searchText}
                onSearchTextChange={setSearchText}
                typeFilter={typeFilter}
                defaultTypeFilter={defaultTypeFilter}
                onTypeFilterChange={(value) => updateParams({ type: value === defaultTypeFilter ? null : value })}
                statusFilter={statusFilter}
                defaultStatusFilter={defaultStatusFilter}
                onStatusFilterChange={(value) => updateParams({ status: value === defaultStatusFilter ? null : value })}
                sortOption={sortOption}
                onSortOptionChange={handleSortOptionChange}
                columnsMenu={
                    <ColumnVisibilityMenu
                        columns={orderedColumns}
                        onColumnMoveBy={moveColumnBy}
                        onResetOrder={resetColumnOrder}
                        isCustomOrder={isCustomOrder}
                        hiddenColumnKeys={hiddenColumnKeys}
                        onColumnVisibleChange={setColumnVisible}
                        onShowAll={showAllColumns}
                    />
                }
                onRefresh={loadContracts}
                isRefreshing={isLoading}
            />

            <div className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-y-auto">
                    <EntityTable
                        tableKey="contracts"
                        columns={orderedColumns}
                        onColumnMove={moveColumn}
                        rows={contractRows}
                        getRowKey={(row) => row.id}
                        getRowStatusColor={(row) => contractStatusColor(row.effectiveStatus)}
                        emptyMessage={resolveEmptyListMessage({
                            emptyMessage: "Nessun contratto disponibile.",
                            searchText: committedSearchText,
                            hasActiveFilters: typeFilter !== defaultTypeFilter || statusFilter !== defaultStatusFilter,
                            filteredMessage: "Nessun contratto corrisponde ai filtri.",
                        })}
                        getRowActions={getRowActions}
                        onRowOpen={(row) => void navigate(entityPaths.contract(row.id))}
                        isInitialLoading={isInitialLoading}
                        isRefetching={isRefetching}
                        loadError={loadError}
                        onRetry={() => void loadContracts()}
                        skeletonRowCount={pageSize}
                        phoneCard={contractPhoneCard}
                        sort={parseSortOption(sortOption)}
                        onSortChange={handleTableSortChange}
                        hiddenColumnKeys={hiddenColumnKeys}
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
                    legend={contractLegend}
                />
            </div>
        </div>
    );
};

export default ContractsPage;
