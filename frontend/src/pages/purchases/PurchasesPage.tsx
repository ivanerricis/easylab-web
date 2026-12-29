import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import EditPurchaseDialog from "@/components/dialogs/edit/editPurchaseDialog";
import CreateEntityButton from "@/components/create-entity-button";
import EntityTable from "@/components/entity-table";
import PageHeader from "@/components/page-header";
import RefreshButton from "@/components/refresh-button";
import SearchInput from "@/components/search-input";
import TablePagination from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RowAction } from "@/components/row-actions";
import { listUrlParams, useListUrlState, useUrlSearchText } from "@/hooks/useListUrlState";
import { usePageShortcut } from "@/hooks/usePageShortcut";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useIsMobile } from "@/hooks/use-mobile";
import { PHONE_LIST_BREAKPOINT, useListAccumulation } from "@/hooks/useListAccumulation";
import { usePendingAction } from "@/hooks/usePendingAction";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import {
    createPurchase,
    deletePurchase,
    getApiErrorMessage,
    getPurchaseRetention,
    listPurchases,
    removePurchases,
    restorePurchases,
    type PurchaseSortBy,
    type PurchaseView,
} from "@/lib/api";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { entityPaths } from "@/lib/entityPaths";
import { purchasePhoneCard } from "@/lib/phoneCards";
import { allTableRowsPageSize } from "@/lib/theme";
import { formatSortOption, parseSortParams, type TableSort } from "@/lib/tableSort";
import type { PurchaseItemDto } from "@/types/dtos";
import { History, ListMinus, Pencil, Plus, Trash2, Undo2, Users } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { getPurchaseColumns } from "./components/purchase-columns";

const tableKey = "purchases";

const viewParam = "view";

const sortFields: Record<PurchaseSortBy, true> = {
    material: true,
    quantity: true,
    customer: true,
    createdAt: true,
    removedAt: true,
};

/**
 * La lista condivisa dei materiali da comprare. Si aggiunge dalla riga veloce in cima (Invio crea la
 * voce con quantità 1, il campo si svuota e resta a fuoco, `n` ci porta il cursore), si modifica dal
 * dialogo, si toglie spuntando le righe: «Togli dalla lista» non cancella, la voce passa nello
 * storico (con «Annulla» subito) e lì si può rimettere in lista o eliminare per davvero.
 */
const PurchasesPage = () => {
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    const view: PurchaseView = searchParams.get(viewParam) === "history" ? "history" : "active";
    const isHistory = view === "history";
    const committedSearchText = searchParams.get(listUrlParams.search) ?? "";
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ [listUrlParams.search]: value })
    );
    const sortValue = searchParams.get(listUrlParams.sort);
    // Senza `sort` nell'indirizzo decide il server (l'ultima aggiunta in cima, nello storico l'ultima tolta).
    const sortParams = sortValue ? parseSortParams<PurchaseSortBy>(sortValue, sortFields, "createdAt:desc") : null;
    // Di serie «Tutte»: è una lista della spesa, si guarda tutta insieme senza sfogliare pagine.
    const [pageSize, setStoredPageSize] = useTableRowsPerPage(tableKey, allTableRowsPageSize);

    // Con «Tutte» (il valore di serie) le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage, {
        onPhone: true,
    });
    const { rows, totalItems, totalPages, isLoading, isInitialLoading, isRefetching, error, reload, loadMore } =
        usePaginatedRows<PurchaseItemDto>({
            fetchRows: (signal, override) =>
                listPurchases({
                    page: fetchPage,
                    pageSize: fetchPageSize,
                    search: committedSearchText,
                    view,
                    sortBy: sortParams?.sortBy,
                    sortOrder: sortParams?.sortOrder,
                    ...override,
                    signal,
                }),
            queryKey: [fetchPage, fetchPageSize, committedSearchText, view, sortValue],
            errorMessage: "Impossibile caricare la lista",
            page: fetchPage,
            onPageOutOfRange: setCurrentPage,
            accumulate,
        });

    const columns = useMemo(() => getPurchaseColumns(view), [view]);

    // --- Riga veloce ---
    const quickAddRef = useRef<HTMLInputElement>(null);
    const [quickMaterial, setQuickMaterial] = useState("");
    usePageShortcut("n", () => quickAddRef.current?.focus());

    // Da «Crea → Acquisto» della barra in basso si arriva col campo già pronto. Lo stato si toglie subito:
    // resta nella cronologia, e ricaricando o tornando indietro il campo ruberebbe il focus.
    const { state: locationState, pathname, search } = useLocation();
    const navigate = useNavigate();
    const shouldFocusQuickAdd = (locationState as { focusQuickAdd?: boolean } | null)?.focusQuickAdd === true;
    useEffect(() => {
        if (shouldFocusQuickAdd) {
            quickAddRef.current?.focus();
            navigate(`${pathname}${search}`, { replace: true, state: null });
        }
    }, [shouldFocusQuickAdd, navigate, pathname, search]);

    const handleQuickAdd = async () => {
        const material = quickMaterial.trim();

        if (material === "") {
            return;
        }

        // Il campo si svuota subito e resta a fuoco: chi dettaglia una lista scrive la voce dopo
        // senza aspettare il server. Se la richiesta fallisce il testo torna, a meno che nel
        // frattempo non se ne sia già scritto un altro.
        setQuickMaterial("");

        try {
            await createPurchase({ material, quantity: 1 });
            await reload();
        } catch (addError) {
            setQuickMaterial((current) => (current === "" ? material : current));
            toast.error(getApiErrorMessage(addError, "Impossibile aggiungere la voce"));
        }
    };

    const handleQuickAddKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        // `isComposing`: con la tastiera di un telefono Invio conferma anche il suggerimento.
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
            event.preventDefault();
            void handleQuickAdd();
        }
    };

    // --- Selezione e rimozione dalla lista ---
    const [selectedKeys, setSelectedKeys] = useState<ReadonlySet<React.Key>>(new Set());
    const [isRemoving, setIsRemoving] = useState(false);
    // Solo le righe che si vedono: dopo un cambio di pagina o di ricerca una scelta vecchia non
    // deve togliere voci che non si vedono più.
    const visibleSelectedIds = useMemo(
        () => rows.filter((row) => selectedKeys.has(row.id)).map((row) => row.id),
        [rows, selectedKeys]
    );

    const removeFromList = async (ids: number[]) => {
        if (ids.length === 0 || isRemoving) {
            return;
        }

        setIsRemoving(true);

        try {
            const removed = await removePurchases(ids);

            setSelectedKeys(new Set());
            await reload();

            if (removed.length === 0) {
                toast.info("Le voci erano già state tolte da qualcun altro");
                return;
            }

            toast.success(
                removed.length === 1 ? "Voce tolta dalla lista" : `${removed.length} voci tolte dalla lista`,
                {
                    duration: 10_000,
                    action: {
                        label: "Annulla",
                        onClick: () => {
                            void (async () => {
                                try {
                                    await restorePurchases(removed);
                                    await reload();
                                } catch (restoreError) {
                                    toast.error(
                                        getApiErrorMessage(restoreError, "Impossibile rimettere le voci in lista")
                                    );
                                }
                            })();
                        },
                    },
                }
            );
        } catch (removeError) {
            toast.error(getApiErrorMessage(removeError, "Impossibile togliere le voci dalla lista"));
        } finally {
            setIsRemoving(false);
        }
    };

    const restoreToList = async (id: number) => {
        try {
            await restorePurchases([id]);
            await reload();
            toast.success("Voce rimessa in lista");
        } catch (restoreError) {
            toast.error(getApiErrorMessage(restoreError, "Impossibile rimettere la voce in lista"));
        }
    };

    // --- Modifica ed eliminazione definitiva ---
    const [rowToEdit, setRowToEdit] = useState<PurchaseItemDto | null>(null);
    const deleteAction = usePendingAction({
        run: (row: PurchaseItemDto) => deletePurchase(row.id),
        successMessage: "Voce eliminata definitivamente",
        errorMessage: "Impossibile eliminare la voce",
        onDone: () => reload(),
    });

    const getRowActions = (row: PurchaseItemDto): RowAction[] =>
        isHistory
            ? [
                  {
                      key: "restore",
                      label: "Rimetti in lista",
                      ariaLabel: `Rimetti in lista ${row.material}`,
                      icon: Undo2,
                      onSelect: () => void restoreToList(row.id),
                  },
                  {
                      key: "delete",
                      label: "Elimina definitivamente",
                      ariaLabel: `Elimina definitivamente ${row.material}`,
                      icon: Trash2,
                      variant: "destructive",
                      onSelect: () => deleteAction.open(row),
                  },
              ]
            : [
                  {
                      key: "edit",
                      label: "Modifica",
                      ariaLabel: `Modifica ${row.material}`,
                      icon: Pencil,
                      onSelect: () => setRowToEdit(row),
                  },
                  {
                      key: "remove",
                      label: "Togli dalla lista",
                      ariaLabel: `Togli dalla lista ${row.material}`,
                      icon: ListMinus,
                      onSelect: () => void removeFromList([row.id]),
                  },
              ];

    // Nelle schede del telefono il cliente è testo semplice (in tabella è un link): si apre dai tre puntini.
    const isPhoneList = useIsMobile(PHONE_LIST_BREAKPOINT);
    const getPhoneRowActions = (row: PurchaseItemDto): RowAction[] => {
        const { customerId } = row;

        return [
            ...getRowActions(row),
            ...(customerId != null && row.customer
                ? [
                      {
                          key: "open-customer",
                          label: "Apri cliente",
                          ariaLabel: `Apri il cliente ${row.customer}`,
                          icon: Users,
                          onSelect: () => void navigate(entityPaths.customer(customerId)),
                      },
                  ]
                : []),
        ];
    };

    // --- Storico ---
    const [historyDays, setHistoryDays] = useState<number | null>(null);

    useEffect(() => {
        if (!isHistory || historyDays != null) {
            return;
        }

        // Solo una nota: se non si legge, la pagina resta com'è e la frase generica basta.
        void getPurchaseRetention()
            .then((retention) => setHistoryDays(retention.historyDays))
            .catch(() => undefined);
    }, [isHistory, historyDays]);

    const toggleHistory = () => {
        setSelectedKeys(new Set());
        // L'ordinamento si azzera: «Tolta il» esiste solo nello storico.
        updateParams({ [viewParam]: isHistory ? null : "history", [listUrlParams.sort]: null });
    };

    const sort: TableSort | undefined = sortParams
        ? { key: sortParams.sortBy, direction: sortParams.sortOrder }
        : undefined;

    const emptyMessage = resolveEmptyListMessage({
        emptyMessage: isHistory ? "Lo storico è vuoto." : "Nessun materiale da acquistare.",
        searchText: committedSearchText,
    });

    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <PageHeader
                title="Da acquistare"
                action={
                    isHistory ? undefined : (
                        <CreateEntityButton
                            className="max-sm:hidden"
                            label="Aggiungi materiale"
                            shortcut="n"
                            onClick={() => quickAddRef.current?.focus()}
                        />
                    )
                }
            />

            <EditPurchaseDialog
                open={rowToEdit != null}
                onOpenChange={(open) => {
                    if (!open) {
                        setRowToEdit(null);
                    }
                }}
                item={rowToEdit}
                onSaved={reload}
            />

            <ConfirmDeleteDialog
                open={deleteAction.isOpen}
                onOpenChange={deleteAction.onOpenChange}
                title="Elimina definitivamente"
                description={
                    deleteAction.pending
                        ? `Sei sicuro di voler eliminare definitivamente «${deleteAction.pending.material}»? Non si potrà più rimettere in lista.`
                        : "Sei sicuro di voler eliminare definitivamente questa voce?"
                }
                isDeleting={deleteAction.isRunning}
                onConfirm={deleteAction.confirm}
            />

            {isHistory ? null : (
                // Il pulsante accanto al campo: sulla tastiera di un telefono il tasto Invio dice «Fine»
                // e non è ovvio che aggiunga la voce. Su desktop Invio resta la via rapida.
                <div className="flex w-full items-center gap-2 sm:max-w-xl">
                    <Input
                        ref={quickAddRef}
                        aria-label="Aggiungi materiale"
                        aria-keyshortcuts="n"
                        placeholder="Aggiungi materiale…"
                        value={quickMaterial}
                        maxLength={255}
                        autoComplete="off"
                        enterKeyHint="done"
                        className="h-10 min-w-0 flex-1 pointer-coarse:h-11"
                        onChange={(event) => setQuickMaterial(event.target.value)}
                        onKeyDown={handleQuickAddKeyDown}
                    />
                    <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        disabled={quickMaterial.trim() === ""}
                        // Non toglie il focus al campo: sul telefono la tastiera resta aperta per la voce dopo.
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={() => {
                            void handleQuickAdd();
                            quickAddRef.current?.focus();
                        }}
                    >
                        <Plus className="size-5" />
                        Aggiungi
                    </Button>
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <RefreshButton onRefresh={reload} isRefreshing={isLoading} />
                <SearchInput value={searchText} onValueChange={setSearchText} placeholder="Cerca materiale..." />
                <Button
                    type="button"
                    variant={isHistory ? "default" : "outline"}
                    size="lg"
                    aria-pressed={isHistory}
                    aria-label={isHistory ? "Nascondi storico" : "Mostra storico"}
                    className="max-sm:aspect-square max-sm:px-0"
                    onClick={toggleHistory}
                >
                    <History />
                    <span className="max-sm:hidden">{isHistory ? "Nascondi storico" : "Mostra storico"}</span>
                </Button>
                {!isHistory && visibleSelectedIds.length > 0 ? (
                    <Button
                        type="button"
                        variant="outline"
                        size="lg"
                        className="max-sm:w-full"
                        disabled={isRemoving}
                        onClick={() => void removeFromList(visibleSelectedIds)}
                    >
                        <ListMinus />
                        Togli dalla lista ({visibleSelectedIds.length})
                    </Button>
                ) : null}
            </div>

            {isHistory ? (
                <p className="text-sm text-muted-foreground">
                    {historyDays != null
                        ? `Le voci tolte si cancellano dopo ${historyDays} ${historyDays === 1 ? "giorno" : "giorni"}.`
                        : "Le voci tolte si cancellano da sole dopo un certo numero di giorni."}
                </p>
            ) : null}

            <div className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-y-auto">
                    <EntityTable
                        tableKey={tableKey}
                        columns={columns}
                        rows={rows}
                        getRowKey={(row) => row.id}
                        emptyMessage={emptyMessage}
                        getRowActions={isPhoneList ? getPhoneRowActions : getRowActions}
                        phoneCard={purchasePhoneCard}
                        phoneSwipe={{ left: "remove", right: "edit" }}
                        onRowOpen={isPhoneList && !isHistory ? setRowToEdit : undefined}
                        isInitialLoading={isInitialLoading}
                        isRefetching={isRefetching}
                        loadError={error}
                        onRetry={() => void reload()}
                        skeletonRowCount={pageSize}
                        sort={sort}
                        onSortChange={(next) => updateParams({ [listUrlParams.sort]: formatSortOption(next) })}
                        selectedKeys={isHistory ? undefined : selectedKeys}
                        onSelectedKeysChange={isHistory ? undefined : setSelectedKeys}
                        getRowSelectionLabel={(row) => `Seleziona ${row.material}`}
                    />
                </div>
                <TablePagination
                    currentPage={currentPage}
                    totalPages={totalPages}
                    totalItems={totalItems}
                    pageSize={pageSize}
                    onPageChange={setCurrentPage}
                    loadMore={loadMore}
                    onPageSizeChange={(nextPageSize) => {
                        setStoredPageSize(nextPageSize);
                        resetPage();
                    }}
                />
            </div>
        </div>
    );
};

export default PurchasesPage;
