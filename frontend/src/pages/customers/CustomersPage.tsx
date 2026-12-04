import { usePhoneLoadMore } from "@/hooks/usePhoneLoadMore";
import CreateEntityButton from "@/components/create-entity-button";
import CreateCustomerDialog, { type CustomerSubmitValues } from "@/components/dialogs/create/createCustomerDialog";
import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import PrintRangeDialog from "@/components/dialogs/printRangeDialog";
import PageHeader from "@/components/page-header";
import ColumnVisibilityMenu from "@/components/column-visibility-menu";
import { useColumnOrder } from "@/hooks/useColumnOrder";
import { useHiddenColumns } from "@/hooks/useHiddenColumns";
import { formatSortOption, parseSortOption, type TableSort } from "@/lib/tableSort";
import TablePagination from "@/components/table-pagination";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
    createCustomer,
    deleteCustomer,
    updateCustomer,
    getCustomerReportsPrintUrl,
    getCustomerInterventionsPrintUrl,
} from "@/lib/api";
import { useState } from "react";
import type { CustomerDto } from "@/types/dtos";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { customerColumns } from "./components/customer-columns";
import CustomersFilters from "./components/customers-filters";
import CustomersTable from "./components/customers-table";
import {
    customerSortOptions,
    DEFAULT_CUSTOMER_SORT_OPTION,
    type CustomerKindFilter,
    type CustomerSortOption,
} from "./components/types";
import { useCustomersRows } from "./hooks/useCustomersRows";
import { listUrlParams, readEnumParam, useListUrlState, useUrlSearchText } from "@/hooks/useListUrlState";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { usePageShortcut } from "@/hooks/usePageShortcut";
import { usePendingAction } from "@/hooks/usePendingAction";
import { openPrintWindow } from "@/lib/utils";
import { formatCustomerName, toCustomerPayload } from "@/lib/customers";
import { entityPaths } from "@/lib/entityPaths";

const kindFilters: CustomerKindFilter[] = ["all", "private", "company"];
const sortOptionValues = customerSortOptions.map((option) => option.value);

type CustomerPrintKind = "reports" | "interventions";

const CustomersPage = () => {
    const navigate = useNavigate();
    const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
    usePageShortcut("n", () => setIsCreateDialogOpen(true));
    // Ricerca, ordinamento e pagina stanno nell'indirizzo: vedi `useListUrlState`.
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    const sortOption = readEnumParam(searchParams, listUrlParams.sort, sortOptionValues, DEFAULT_CUSTOMER_SORT_OPTION);
    const kindFilter = readEnumParam(searchParams, "kind", kindFilters, "all");
    const committedSearchText = searchParams.get(listUrlParams.search) ?? "";
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ [listUrlParams.search]: value })
    );
    // Un solo stato per dialogo + bersaglio: `open={customerToEdit != null}` basta da solo,
    // niente booleano separato da tenere allineato.
    const [customerToEdit, setCustomerToEdit] = useState<CustomerDto | null>(null);
    const [printCustomerId, setPrintCustomerId] = useState<number | null>(null);
    const [printKind, setPrintKind] = useState<CustomerPrintKind>("reports");
    const [pageSize, setStoredPageSize] = useTableRowsPerPage("customers");
    // Sul telefono «Carica altri» al posto delle pagine: vedi `usePhoneLoadMore`.
    const { fetchPage, fetchPageSize } = usePhoneLoadMore(currentPage, pageSize);
    const { hiddenColumnKeys, setColumnVisible, showAllColumns } = useHiddenColumns("customers", customerColumns);
    // L'ordine delle colonne vale per tabella e menu insieme: entrambi ricevono `orderedColumns`.
    const { orderedColumns, moveColumn, moveColumnBy, resetColumnOrder, isCustomOrder } = useColumnOrder(
        "customers",
        customerColumns
    );
    const {
        customerRows,
        totalItems,
        totalPages,
        isLoading,
        isInitialLoading,
        isRefetching,
        loadError,
        loadCustomers,
    } = useCustomersRows({
        searchText: committedSearchText,
        kindFilter,
        sortOption,
        currentPage: fetchPage,
        pageSize: fetchPageSize,
        onPageOutOfRange: setCurrentPage,
    });
    const deleteAction = usePendingAction({
        run: (customer: CustomerDto) => deleteCustomer(customer.id),
        successMessage: "Cliente eliminato con successo",
        errorMessage: "Impossibile eliminare il cliente",
        onDone: () => loadCustomers(),
    });

    const handleSortOptionChange = (value: CustomerSortOption) =>
        updateParams({ [listUrlParams.sort]: value === DEFAULT_CUSTOMER_SORT_OPTION ? null : value });

    const handleKindFilterChange = (value: CustomerKindFilter) =>
        updateParams({ kind: value === "all" ? null : value });

    // Dalle intestazioni arrivano solo le coppie campo/verso che le colonne dichiarano, e sono
    // tutte fra le opzioni del menu: il cast non allarga niente.
    const handleTableSortChange = (nextSort: TableSort) =>
        handleSortOptionChange(formatSortOption(nextSort) as CustomerSortOption);

    const setPageSize = (nextPageSize: typeof pageSize) => {
        setStoredPageSize(nextPageSize);
        resetPage();
    };

    const handleCreateCustomer = async (values: CustomerSubmitValues) => {
        await createCustomer(toCustomerPayload(values));

        void loadCustomers();
    };

    const handleOpenEditDialog = (id: number) => {
        const customer = customerRows.find((item) => item.id === id);

        if (!customer) {
            toast.error("Cliente non trovato");
            return;
        }

        setCustomerToEdit(customer);
    };

    const handleEditCustomer = async (values: CustomerSubmitValues) => {
        if (!customerToEdit) {
            return;
        }

        await updateCustomer(customerToEdit.id, toCustomerPayload(values));

        // Senza `await`: il dialogo si chiude appena il server conferma, la lista si ricarica
        // dietro (`reload` gestisce da sé i propri errori). Stesso schema negli altri dialoghi.
        void loadCustomers();
    };

    const handleOpenCustomer = (id: number) => {
        navigate(entityPaths.customer(id));
    };

    const handlePrintCustomer = (id: number) => {
        setPrintKind("reports");
        setPrintCustomerId(id);
    };

    const handleConfirmPrintCustomer = (range: { dateFrom?: string; dateTo?: string }) => {
        if (printCustomerId == null) {
            return;
        }

        openPrintWindow(
            printKind === "interventions"
                ? getCustomerInterventionsPrintUrl(printCustomerId, range)
                : getCustomerReportsPrintUrl(printCustomerId, range)
        );
    };

    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4">
            <PageHeader
                title="Clienti"
                // L'esportazione CSV sta in Impostazioni → Esportazione: è un'operazione
                // sull'archivio, non una delle azioni quotidiane di questa pagina.
                action={
                    <CreateEntityButton
                        label="Crea nuovo cliente"
                        shortcut="n"
                        onClick={() => setIsCreateDialogOpen(true)}
                    />
                }
            />

            {isCreateDialogOpen && (
                <CreateCustomerDialog
                    open={isCreateDialogOpen}
                    onOpenChange={setIsCreateDialogOpen}
                    onSubmit={handleCreateCustomer}
                />
            )}

            {customerToEdit && (
                <CreateCustomerDialog
                    open={customerToEdit != null}
                    onOpenChange={(open) => {
                        if (!open) {
                            setCustomerToEdit(null);
                        }
                    }}
                    mode="edit"
                    initialValues={customerToEdit}
                    onSubmit={handleEditCustomer}
                />
            )}

            <PrintRangeDialog
                open={printCustomerId != null}
                onOpenChange={(open) => {
                    if (!open) {
                        setPrintCustomerId(null);
                    }
                }}
                title="Stampa resoconto cliente"
                onConfirm={handleConfirmPrintCustomer}
                extraFields={
                    <div className="grid gap-1">
                        <Label htmlFor="print-customer-kind" className="text-lg">
                            Cosa stampare
                        </Label>
                        <Select value={printKind} onValueChange={(value) => setPrintKind(value as CustomerPrintKind)}>
                            <SelectTrigger id="print-customer-kind" className="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent position="popper">
                                <SelectItem value="reports">Report</SelectItem>
                                <SelectItem value="interventions">Interventi</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>
                }
            />

            {deleteAction.pending && (
                <ConfirmDeleteDialog
                    open={deleteAction.isOpen}
                    onOpenChange={deleteAction.onOpenChange}
                    title="Elimina cliente"
                    description={
                        deleteAction.pending
                            ? `Sei sicuro di voler eliminare il cliente ${formatCustomerName(deleteAction.pending)}?`
                            : "Sei sicuro di voler eliminare questo cliente?"
                    }
                    isDeleting={deleteAction.isRunning}
                    onConfirm={deleteAction.confirm}
                />
            )}

            <CustomersFilters
                searchText={searchText}
                onSearchTextChange={setSearchText}
                kindFilter={kindFilter}
                onKindFilterChange={handleKindFilterChange}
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
                onRefresh={loadCustomers}
                isRefreshing={isLoading}
            />

            <div className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <CustomersTable
                        isInitialLoading={isInitialLoading}
                        isRefetching={isRefetching}
                        loadError={loadError}
                        onRetry={() => void loadCustomers()}
                        skeletonRowCount={pageSize}
                        columns={orderedColumns}
                        onColumnMove={moveColumn}
                        sort={parseSortOption(sortOption)}
                        onSortChange={handleTableSortChange}
                        hiddenColumnKeys={hiddenColumnKeys}
                        searchText={committedSearchText}
                        rows={customerRows}
                        onOpenCustomer={handleOpenCustomer}
                        onPrintCustomer={handlePrintCustomer}
                        onEditCustomer={handleOpenEditDialog}
                        onDeleteCustomer={deleteAction.open}
                    />
                </div>
                <TablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    loadMoreOnPhone
                    onPageSizeChange={setPageSize}
                />
            </div>
        </div>
    );
};

export default CustomersPage;
