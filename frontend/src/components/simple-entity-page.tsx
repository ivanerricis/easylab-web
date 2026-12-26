import type { PhoneCard } from "@/lib/phoneCards";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import CreateEntityButton from "@/components/create-entity-button";
import EntityCrudTable from "@/components/entity-crud-table";
import type { EntityColumn } from "@/components/entity-table";
import PageHeader from "@/components/page-header";
import RefreshButton from "@/components/refresh-button";
import SearchInput from "@/components/search-input";
import TablePagination from "@/components/table-pagination";
import { formatSortOption, parseSortOption, type SortDirection } from "@/lib/tableSort";
import { useSearchableRows } from "@/hooks/useSearchableRows";
import { listUrlParams, useListUrlState, useUrlSearchText } from "@/hooks/useListUrlState";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { usePageShortcut } from "@/hooks/usePageShortcut";
import { usePendingAction } from "@/hooks/usePendingAction";
import type { PaginatedResponse } from "@/lib/api/client";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

/**
 * Le proprietà che il dialogo di un'anagrafica deve accettare per stare qui dentro. Sono
 * quelle che i dialoghi `create*` hanno già: uno solo serve sia a creare che a modificare,
 * distinguendo i due casi con `mode`.
 */
export type EntityDialogProps<TRow, TValues> = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (values: TValues) => Promise<void> | void;
    mode?: "create" | "edit";
    initialValues?: TRow | null;
};

type SimpleEntityPageProps<TRow extends { id: number }, TValues, TSortBy extends string> = {
    title: string;
    /** Etichetta del pulsante di creazione, es. "Crea tecnico". */
    createLabel: string;
    searchPlaceholder: string;
    /** Al singolare e minuscolo ("tecnico"): finisce nelle etichette di accessibilità. */
    entityLabel: string;
    /** Chiave delle preferenze salvate (larghezze colonne, righe per pagina). */
    tableKey: string;
    columns: EntityColumn<TRow>[];
    emptyMessage: string;
    listRows: (params: {
        page: number;
        pageSize: number;
        search: string;
        sortBy?: TSortBy;
        sortOrder?: SortDirection;
        signal: AbortSignal;
    }) => Promise<PaginatedResponse<TRow>>;
    loadErrorMessage: string;
    /** Il dialogo dell'entità, usato sia in creazione sia in modifica. */
    Dialog: (props: EntityDialogProps<TRow, TValues>) => ReactNode;
    onCreate: (values: TValues) => Promise<unknown>;
    onEdit: (row: TRow, values: TValues) => Promise<unknown>;
    onDelete: (row: TRow) => Promise<unknown>;
    /** Mostrato se si prova a modificare una riga sparita nel frattempo. */
    notFoundMessage: string;
    deleteTitle: string;
    /** Il testo cambia con l'entità perché cambia il nome da mostrare, e l'articolo. */
    deleteDescription: (row: TRow) => string;
    deleteFallbackDescription: string;
    deleteSuccessMessage: string;
    deleteErrorMessage: string;
    /** Solo per le entità che hanno una scheda propria: dove porta il pulsante "Apri". */
    getOpenPath?: (id: number) => string;
    /** La scheda corta sul telefono: vedi `EntityTable`. */
    phoneCard?: (row: TRow) => PhoneCard;
    /** Righe che il server non lascia modificare né eliminare: vedi `EntityCrudTable`. */
    isRowLocked?: (row: TRow) => boolean;
};

/**
 * Le pagine delle quattro anagrafiche — tecnici, collaboratori, dispositivi, difetti.
 *
 * Erano quattro file di circa 190 righe l'uno, identici riga per riga a meno dei nomi dei
 * campi e delle scritte: stessa ricerca con debounce, stessa paginazione, stessi tre
 * dialoghi, stessa gestione degli errori. È la stessa duplicazione che il backend aveva già
 * eliminato con `createCrudRouter` e che le tabelle avevano già eliminato con `EntityTable`;
 * qui restava la pagina.
 *
 * Restano fuori di proposito clienti, report e interventi: hanno filtri, ordinamenti e
 * azioni di riga propri, e ridurli a configurazione costerebbe più di quanto farebbe
 * risparmiare.
 */
const SimpleEntityPage = <TRow extends { id: number }, TValues, TSortBy extends string = string>({
    title,
    createLabel,
    searchPlaceholder,
    entityLabel,
    tableKey,
    columns,
    emptyMessage,
    listRows,
    loadErrorMessage,
    Dialog,
    onCreate,
    onEdit,
    onDelete,
    notFoundMessage,
    deleteTitle,
    deleteDescription,
    deleteFallbackDescription,
    deleteSuccessMessage,
    deleteErrorMessage,
    getOpenPath,
    isRowLocked,
    phoneCard,
}: SimpleEntityPageProps<TRow, TValues, TSortBy>) => {
    const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
    usePageShortcut("n", () => setIsCreateDialogOpen(true));
    // Ricerca e pagina stanno nell'indirizzo, come nelle altre liste: vedi `useListUrlState`.
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    const committedSearchText = searchParams.get(listUrlParams.search) ?? "";
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ [listUrlParams.search]: value })
    );
    // L'ordinamento dalle intestazioni sta nell'indirizzo come nelle altre liste (`?sort=campo:verso`).
    // I campi ammessi sono quelli delle colonne con `sortKey`: un valore scritto a mano o rimasto in
    // un link vecchio non parte verso il server, e la lista torna all'ordine di serie.
    const sortValue = searchParams.get(listUrlParams.sort);
    const parsedSort = sortValue ? parseSortOption(sortValue) : null;
    const sort =
        parsedSort && sortValue?.split(":").length === 2 && columns.some((column) => column.sortKey === parsedSort.key)
            ? parsedSort
            : null;
    // Il dialogo è aperto se e solo se c'è una riga bersaglio: un booleano a parte poteva
    // disallinearsi da essa (aperto ma senza riga, o viceversa), come succedeva prima.
    const [rowToEdit, setRowToEdit] = useState<TRow | null>(null);
    const [pageSize, setStoredPageSize] = useTableRowsPerPage(tableKey);
    // Con «Tutte» (e sul telefono) le righe si accumulano invece di cambiare pagina: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage, {
        onPhone: true,
    });
    const { rows, totalItems, totalPages, isLoading, isInitialLoading, isRefetching, error, reload, loadMore } =
        useSearchableRows<TRow, TSortBy>({
            fetchRows: listRows,
            searchText: committedSearchText,
            sort: sort ? { sortBy: sort.key as TSortBy, sortOrder: sort.direction } : undefined,
            currentPage: fetchPage,
            pageSize: fetchPageSize,
            errorMessage: loadErrorMessage,
            onPageOutOfRange: setCurrentPage,
            accumulate,
        });
    const deleteAction = usePendingAction({
        run: onDelete,
        successMessage: deleteSuccessMessage,
        errorMessage: deleteErrorMessage,
        onDone: () => reload(),
    });

    // Lista vuota e ricerca senza esiti hanno frasi diverse: vedi `resolveEmptyListMessage`.
    const resolvedEmptyMessage = resolveEmptyListMessage({ emptyMessage, searchText: committedSearchText });

    const setPageSize = (nextPageSize: typeof pageSize) => {
        setStoredPageSize(nextPageSize);
        resetPage();
    };

    const handleCreate = async (values: TValues) => {
        await onCreate(values);
        void reload();
    };

    const handleOpenEditDialog = (id: number) => {
        const row = rows.find((item) => item.id === id);

        if (!row) {
            toast.error(notFoundMessage);
            return;
        }

        setRowToEdit(row);
    };

    const handleEdit = async (values: TValues) => {
        if (!rowToEdit) {
            return;
        }

        await onEdit(rowToEdit, values);
        void reload();
    };

    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <PageHeader
                title={title}
                action={
                    <CreateEntityButton label={createLabel} shortcut="n" onClick={() => setIsCreateDialogOpen(true)} />
                }
            />

            <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen} onSubmit={handleCreate} />

            <Dialog
                open={rowToEdit != null}
                onOpenChange={(open) => {
                    if (!open) {
                        setRowToEdit(null);
                    }
                }}
                mode="edit"
                initialValues={rowToEdit}
                onSubmit={handleEdit}
            />

            <ConfirmDeleteDialog
                open={deleteAction.isOpen}
                onOpenChange={deleteAction.onOpenChange}
                title={deleteTitle}
                description={deleteAction.pending ? deleteDescription(deleteAction.pending) : deleteFallbackDescription}
                isDeleting={deleteAction.isRunning}
                onConfirm={deleteAction.confirm}
            />

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <RefreshButton onRefresh={reload} isRefreshing={isLoading} />
                <SearchInput value={searchText} onValueChange={setSearchText} placeholder={searchPlaceholder} />
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-y-auto">
                    <EntityCrudTable
                        tableKey={tableKey}
                        columns={columns}
                        rows={rows}
                        emptyMessage={resolvedEmptyMessage}
                        entityLabel={entityLabel}
                        getOpenPath={getOpenPath}
                        onEdit={handleOpenEditDialog}
                        onDelete={deleteAction.open}
                        isRowLocked={isRowLocked}
                        isInitialLoading={isInitialLoading}
                        isRefetching={isRefetching}
                        loadError={error}
                        onRetry={() => void reload()}
                        skeletonRowCount={pageSize}
                        phoneCard={phoneCard}
                        sort={sort ?? undefined}
                        onSortChange={(next) => updateParams({ [listUrlParams.sort]: formatSortOption(next) })}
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

export default SimpleEntityPage;
