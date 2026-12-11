import CardDashboard from "@/pages/dashboard/components/cardDashboard";
import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import CashMovementDialog from "@/components/dialogs/edit/cashMovementDialog";
import PrintRangeDialog from "@/components/dialogs/printRangeDialog";
import EntityTable from "@/components/entity-table";
import DateRangeFilter from "@/components/filters/date-range-filter";
import FilterSelect from "@/components/filters/filter-select";
import PageHeader from "@/components/page-header";
import RefreshButton from "@/components/refresh-button";
import type { RowAction } from "@/components/row-actions";
import SearchInput from "@/components/search-input";
import TablePagination from "@/components/table-pagination";
import { Button } from "@/components/ui/button";
import {
    listUrlParams,
    readDateParam,
    readEnumParam,
    useListUrlState,
    useUrlSearchText,
} from "@/hooks/useListUrlState";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { usePendingAction } from "@/hooks/usePendingAction";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { deleteCashMovement, getCashPrintUrl, getCashSummary, listCashMovements, type ManualCashKind } from "@/lib/api";
import { cashKindLabels, isManualCashMovement } from "@/lib/cash";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { formatSortOption, type TableSort } from "@/lib/tableSort";
import { formatDateISO, formatEuro, openPrintWindow } from "@/lib/utils";
import type { CashMovementDto, CashMovementKind, CashSummaryDto } from "@/types/dtos";
import {
    Banknote,
    CircleMinus,
    CirclePlus,
    ListFilter,
    Minus,
    Pencil,
    Plus,
    Printer,
    Trash2,
    Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { getCashColumns } from "./components/cash-columns";

const tableKey = "cash";
const kindParam = "kind";

const kindFilters: readonly CashMovementKind[] = ["intervention", "deposit", "withdrawal"];
const kindFilterLabels: Record<CashMovementKind, string> = {
    intervention: "Solo interventi",
    deposit: "Solo aggiunte",
    withdrawal: "Solo prelievi",
};

/** Il mese in corso, da primo a ultimo giorno: il periodo di partenza della pagina. */
const currentMonthRange = () => {
    const now = new Date();

    return {
        dateFrom: formatDateISO(new Date(now.getFullYear(), now.getMonth(), 1)),
        dateTo: formatDateISO(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
    };
};

type SummaryState = { data: CashSummaryDto | null; isLoading: boolean };

/**
 * La cassa dei contanti: gli interventi pagati in contanti entrano da soli, le aggiunte e
 * i prelievi si registrano a mano con una motivazione. In alto il saldo di oggi e i totali del
 * periodo; la pagina non scorre, scorre solo la tabella (come «Da acquistare»).
 */
const CashPage = () => {
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    const committedSearchText = searchParams.get(listUrlParams.search) ?? "";
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ [listUrlParams.search]: value })
    );
    const kindFilter = readEnumParam<CashMovementKind | "all">(searchParams, kindParam, [...kindFilters, "all"], "all");
    const sortOrder = searchParams.get(listUrlParams.sort) === "occurredAt:asc" ? "asc" : "desc";
    const [pageSize, setStoredPageSize] = useTableRowsPerPage(tableKey);

    // Senza date nell'indirizzo il periodo è il mese in corso; con anche una sola data, quella che
    // c'è e l'altro estremo aperto. «Pulisci date» toglie entrambi e riporta al mese in corso.
    const [defaultRange] = useState(currentMonthRange);
    const urlDateFrom = readDateParam(searchParams, listUrlParams.dateFrom);
    const urlDateTo = readDateParam(searchParams, listUrlParams.dateTo);
    const hasPeriodParams = urlDateFrom != null || urlDateTo != null;
    const dateFrom = hasPeriodParams ? urlDateFrom : defaultRange.dateFrom;
    const dateTo = hasPeriodParams ? urlDateTo : defaultRange.dateTo;

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage);
    const { rows, totalItems, totalPages, isLoading, isInitialLoading, isRefetching, error, reload, loadMore } =
        usePaginatedRows<CashMovementDto>({
            fetchRows: (signal, override) =>
                listCashMovements({
                    page: fetchPage,
                    pageSize: fetchPageSize,
                    search: committedSearchText,
                    kind: kindFilter === "all" ? undefined : kindFilter,
                    dateFrom,
                    dateTo,
                    sortOrder,
                    ...override,
                    signal,
                }),
            queryKey: [fetchPage, fetchPageSize, committedSearchText, kindFilter, dateFrom, dateTo, sortOrder],
            errorMessage: "Impossibile caricare i movimenti di cassa",
            page: fetchPage,
            onPageOutOfRange: setCurrentPage,
            accumulate,
        });

    // --- Riquadri ---
    const [summary, setSummary] = useState<SummaryState>({ data: null, isLoading: true });

    // Cambia a ogni modifica: rifà la richiesta dei riquadri senza che l'effetto debba chiamare
    // uno `setState` da solo.
    const [summaryVersion, setSummaryVersion] = useState(0);

    useEffect(() => {
        const controller = new AbortController();

        getCashSummary({ dateFrom, dateTo }, controller.signal)
            .then((data) => setSummary({ data, isLoading: false }))
            .catch(() => {
                // Un riquadro che non si legge mostra «—»: la tabella ha già il suo messaggio d'errore.
                if (!controller.signal.aborted) {
                    setSummary({ data: null, isLoading: false });
                }
            });

        return () => controller.abort();
    }, [dateFrom, dateTo, summaryVersion]);

    /** Dopo ogni modifica cambiano sia le righe (e i saldi) sia i riquadri. */
    const reloadAll = useCallback(async () => {
        setSummaryVersion((version) => version + 1);
        await reload();
    }, [reload]);

    const totals = summary.data?.totals;
    const money = (value: number | undefined) => (value == null ? "—" : formatEuro(value));
    const incomeAmount = totals?.intervention.amount;

    // --- Dialogo di registrazione / modifica ---
    // `open` separato da quello che si sta modificando: alla chiusura il dialogo non cambia titolo
    // mentre si dissolve.
    const [dialogOpen, setDialogOpen] = useState(false);
    const [movementToEdit, setMovementToEdit] = useState<CashMovementDto | null>(null);
    const [newKind, setNewKind] = useState<ManualCashKind>("deposit");

    const openNew = (kind: ManualCashKind) => {
        setMovementToEdit(null);
        setNewKind(kind);
        setDialogOpen(true);
    };

    // --- Eliminazione ---
    const deleteAction = usePendingAction({
        run: (row: CashMovementDto) => deleteCashMovement(row.id),
        successMessage: "Movimento eliminato",
        errorMessage: "Impossibile eliminare il movimento",
        onDone: () => reloadAll(),
    });

    const getRowActions = (row: CashMovementDto): RowAction[] =>
        // Gli interventi si correggono dall'intervento: qui non hanno azioni.
        isManualCashMovement(row)
            ? [
                  {
                      key: "edit",
                      label: "Modifica",
                      ariaLabel: `Modifica ${cashKindLabels[row.kind].toLowerCase()} di ${formatEuro(row.amount)}`,
                      icon: Pencil,
                      onSelect: () => {
                          setMovementToEdit(row);
                          setDialogOpen(true);
                      },
                  },
                  {
                      key: "delete",
                      label: "Elimina",
                      ariaLabel: `Elimina ${cashKindLabels[row.kind].toLowerCase()} di ${formatEuro(row.amount)}`,
                      icon: Trash2,
                      variant: "destructive",
                      onSelect: () => deleteAction.open(row),
                  },
              ]
            : [];

    // --- Stampa ---
    const [printOpen, setPrintOpen] = useState(false);

    const columns = useMemo(() => getCashColumns(), []);
    const sort: TableSort = { key: "occurredAt", direction: sortOrder };

    const emptyMessage = resolveEmptyListMessage({
        emptyMessage: "Nessun movimento nel periodo.",
        searchText: committedSearchText,
        hasActiveFilters: kindFilter !== "all",
        filteredMessage: "Nessun movimento corrisponde ai filtri.",
    });

    const deletePending = deleteAction.pending;

    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4">
            <PageHeader
                title="Cassa"
                action={
                    <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" variant="outline" size="lg" onClick={() => setPrintOpen(true)}>
                            <Printer />
                            Stampa resoconto
                        </Button>
                        {/* Outline con testo rosso: il rosso pieno nell'app vuol dire «elimina». */}
                        <Button
                            type="button"
                            variant="outline"
                            size="lg"
                            className="text-destructive-text hover:text-destructive-text"
                            onClick={() => openNew("withdrawal")}
                        >
                            <Minus />
                            Prelievo
                        </Button>
                        <Button type="button" size="lg" onClick={() => openNew("deposit")}>
                            <Plus />
                            Aggiunta
                        </Button>
                    </div>
                }
            />

            <CashMovementDialog
                open={dialogOpen}
                onOpenChange={setDialogOpen}
                movement={movementToEdit}
                initialKind={newKind}
                currentBalance={summary.data?.balance ?? null}
                onSaved={reloadAll}
            />

            <PrintRangeDialog
                open={printOpen}
                onOpenChange={setPrintOpen}
                title="Stampa resoconto di cassa"
                description="Scegli il periodo del resoconto: di serie è quello che stai guardando."
                initialRange={{ dateFrom, dateTo }}
                onConfirm={(range) => openPrintWindow(getCashPrintUrl(range))}
            />

            <ConfirmDeleteDialog
                open={deleteAction.isOpen}
                onOpenChange={deleteAction.onOpenChange}
                title="Elimina movimento"
                description={
                    deletePending
                        ? `Sei sicuro di voler eliminare ${deletePending.kind === "withdrawal" ? "il prelievo" : "l'aggiunta"} di ${formatEuro(deletePending.amount)}? «${deletePending.reason ?? ""}» Il saldo verrà ricalcolato.`
                        : "Sei sicuro di voler eliminare questo movimento?"
                }
                isDeleting={deleteAction.isRunning}
                onConfirm={deleteAction.confirm}
            />

            {/* Conta la larghezza del contenuto, non della finestra (come la Dashboard): a 1024px con
                la barra laterale aperta quattro riquadri non ci stavano e uscivano a destra. */}
            <div className="@container">
                <div className="grid grid-cols-2 gap-3 @min-[56rem]:grid-cols-4">
                    <CardDashboard
                        // `balance` è il saldo di oggi (tutti i movimenti), non quello a fine periodo: gli altri
                        // riquadri sono invece totali del periodo scelto.
                        text="Saldo oggi"
                        icon={Wallet}
                        iconColor="text-primary"
                        numberColor="text-primary-text"
                        number={money(summary.data?.balance)}
                        isLoading={summary.isLoading}
                    />
                    <CardDashboard
                        text="Incassi interventi del periodo"
                        mobileText="Incassi"
                        icon={Banknote}
                        number={money(incomeAmount)}
                        isLoading={summary.isLoading}
                    />
                    <CardDashboard
                        text="Aggiunte del periodo"
                        mobileText="Aggiunte"
                        icon={CirclePlus}
                        iconColor="text-emerald-600 dark:text-emerald-400"
                        number={money(totals?.deposit.amount)}
                        isLoading={summary.isLoading}
                    />
                    <CardDashboard
                        text="Prelievi del periodo"
                        mobileText="Prelievi"
                        icon={CircleMinus}
                        iconColor="text-destructive"
                        number={money(totals?.withdrawal.amount)}
                        isLoading={summary.isLoading}
                    />
                </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                <RefreshButton onRefresh={reloadAll} isRefreshing={isLoading} />
                <SearchInput value={searchText} onValueChange={setSearchText} placeholder="Cerca movimento..." />
                <DateRangeFilter
                    dateFrom={dateFrom}
                    onDateFromChange={(value) =>
                        // Con una data sola l'altro estremo resta quello in vista: scriverlo nell'indirizzo
                        // evita che togliere un estremo riporti al mese di partenza.
                        updateParams({
                            [listUrlParams.dateFrom]: value ?? null,
                            [listUrlParams.dateTo]: dateTo ?? null,
                        })
                    }
                    dateTo={dateTo}
                    onDateToChange={(value) =>
                        updateParams({
                            [listUrlParams.dateFrom]: dateFrom ?? null,
                            [listUrlParams.dateTo]: value ?? null,
                        })
                    }
                    onClearDates={() => updateParams({ [listUrlParams.dateFrom]: null, [listUrlParams.dateTo]: null })}
                />
                <FilterSelect
                    value={kindFilter}
                    onValueChange={(value) => updateParams({ [kindParam]: value === "all" ? null : value })}
                    options={kindFilters.map((value) => ({ value, label: kindFilterLabels[value] }))}
                    allOption={{ value: "all", label: "Tutti i movimenti" }}
                    label="Filtra per tipo"
                    icon={ListFilter}
                />
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <EntityTable
                        tableKey={tableKey}
                        columns={columns}
                        rows={rows}
                        getRowKey={(row) => row.id}
                        emptyMessage={emptyMessage}
                        getRowActions={getRowActions}
                        isInitialLoading={isInitialLoading}
                        isRefetching={isRefetching}
                        loadError={error}
                        onRetry={() => void reload()}
                        skeletonRowCount={pageSize}
                        sort={sort}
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
                    onPageSizeChange={(nextPageSize) => {
                        setStoredPageSize(nextPageSize);
                        resetPage();
                    }}
                />
            </div>
        </div>
    );
};

export default CashPage;
