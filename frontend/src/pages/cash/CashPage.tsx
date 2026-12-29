import CardDashboard from "@/pages/dashboard/components/cardDashboard";
import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import CashMovementDialog from "@/components/dialogs/edit/cashMovementDialog";
import PrintRangeDialog from "@/components/dialogs/printRangeDialog";
import EntityTable from "@/components/entity-table";
import DateRangeFilter from "@/components/filters/date-range-filter";
import FilterSelect from "@/components/filters/filter-select";
import MobileFiltersSheet, { MobileFilterField } from "@/components/filters/mobile-filters-sheet";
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
import { useIsMobile } from "@/hooks/use-mobile";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { PHONE_LIST_BREAKPOINT, useListAccumulation } from "@/hooks/useListAccumulation";
import { usePendingAction } from "@/hooks/usePendingAction";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { deleteCashMovement, getCashPrintUrl, getCashSummary, listCashMovements, type ManualCashKind } from "@/lib/api";
import { cashKindLabels, isManualCashMovement } from "@/lib/cash";
import { resolveEmptyListMessage } from "@/lib/emptyListMessage";
import { cashDayGroup, cashPhoneCard } from "@/lib/phoneCards";
import { extractInterventionRefs } from "@/lib/cashReason";
import { entityPaths } from "@/lib/entityPaths";
import { formatSortOption, type TableSort } from "@/lib/tableSort";
import { getMonthKey, getMonthLabel, getMonthRange, getWholeMonthKey, shiftMonthKey } from "@/lib/monthKey";
import { cn, formatDateISO, formatEuro, openPrintWindow } from "@/lib/utils";
import type { CashMovementDto, CashMovementKind, CashSummaryDto } from "@/types/dtos";
import {
    ArrowUpRight,
    Banknote,
    ChevronLeft,
    ChevronRight,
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
import { useNavigate } from "react-router-dom";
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

/** `period` dice di quale periodo sono i totali: vedi `isPeriodLoading`. */
type SummaryState = { data: CashSummaryDto | null; isLoading: boolean; period: string };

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

    // Le frecce sfogliano i mesi interi, accanto ai campi delle date che restano per i periodi
    // liberi. Il mese di partenza è quello della data «Dal» (o «Al», o di oggi se il periodo è aperto).
    const isMobile = useIsMobile();
    const wholeMonthKey = getWholeMonthKey(dateFrom, dateTo);
    const anchorMonthKey = (dateFrom ?? dateTo)?.slice(0, 7) ?? getMonthKey(new Date());
    const goToMonth = (delta: number) => {
        const range = getMonthRange(shiftMonthKey(anchorMonthKey, delta));
        updateParams({ [listUrlParams.dateFrom]: range.dateFrom, [listUrlParams.dateTo]: range.dateTo });
    };

    // Gli stessi controlli nella barra (computer) e nel pannello «Filtri» (telefono).
    const dateRange = (layout?: "stacked") => (
        <DateRangeFilter
            layout={layout}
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
    );
    const monthStepper = (className?: string) => (
        <div className={cn("flex items-center gap-1", className)} role="group" aria-label="Cambia mese">
            <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Mese precedente"
                title="Mese precedente"
                onClick={() => goToMonth(-1)}
            >
                <ChevronLeft />
            </Button>
            {wholeMonthKey ? (
                <span className="min-w-28 text-center text-sm font-medium capitalize" aria-live="polite">
                    {getMonthLabel(wholeMonthKey)}
                </span>
            ) : null}
            <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Mese successivo"
                title="Mese successivo"
                onClick={() => goToMonth(1)}
            >
                <ChevronRight />
            </Button>
        </div>
    );
    const kindSelect = (variant?: "sheet") => (
        <FilterSelect
            variant={variant}
            value={kindFilter}
            onValueChange={(value) => updateParams({ [kindParam]: value === "all" ? null : value })}
            options={kindFilters.map((value) => ({ value, label: kindFilterLabels[value] }))}
            allOption={{ value: "all", label: "Tutti i movimenti" }}
            label="Filtra per tipo"
            icon={ListFilter}
        />
    );

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage, {
        onPhone: true,
    });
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
    const [summary, setSummary] = useState<SummaryState>({ data: null, isLoading: true, period: "" });
    const period = `${dateFrom ?? ""}/${dateTo ?? ""}`;
    // Cambiando periodo i totali di prima non valgono più, mentre il saldo di oggi sì.
    const isPeriodLoading = summary.isLoading || summary.period !== period;

    // Cambia a ogni modifica: rifà la richiesta dei riquadri senza che l'effetto debba chiamare
    // uno `setState` da solo.
    const [summaryVersion, setSummaryVersion] = useState(0);

    useEffect(() => {
        const controller = new AbortController();

        getCashSummary({ dateFrom, dateTo }, controller.signal)
            .then((data) => setSummary({ data, isLoading: false, period }))
            .catch(() => {
                // Un riquadro che non si legge mostra «—»: la tabella ha già il suo messaggio d'errore.
                if (!controller.signal.aborted) {
                    setSummary({ data: null, isLoading: false, period });
                }
            });

        return () => controller.abort();
    }, [dateFrom, dateTo, period, summaryVersion]);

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

    // Nelle schede del telefono la descrizione è testo semplice: gli interventi, che in tabella sono link,
    // si aprono dai tre puntini.
    const navigate = useNavigate();
    const isPhoneList = useIsMobile(PHONE_LIST_BREAKPOINT);
    const getPhoneRowActions = (row: CashMovementDto): RowAction[] => [
        ...(isManualCashMovement(row)
            ? extractInterventionRefs(row.reason ?? "")
            : row.interventionId != null
              ? [row.interventionId]
              : []
        ).map((id) => ({
            key: `open-${id}`,
            label: `Apri intervento #${id}`,
            ariaLabel: `Apri intervento #${id}`,
            icon: ArrowUpRight,
            onSelect: () => void navigate(entityPaths.intervention(id)),
        })),
        ...getRowActions(row),
    ];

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
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <PageHeader
                title="Cassa"
                action={
                    // Sotto `md` i tre pulsanti restano solo icone, quadrati, accanto al titolo: con le
                    // etichette andavano su due righe e spingevano giù la lista (il nome resta in `aria-label`).
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="lg"
                            className="max-md:aspect-square max-md:px-0"
                            aria-label="Stampa resoconto"
                            title="Stampa resoconto"
                            onClick={() => setPrintOpen(true)}
                        >
                            <Printer />
                            <span className="hidden md:inline">Stampa resoconto</span>
                        </Button>
                        {/* Outline con testo rosso: il rosso pieno nell'app vuol dire «elimina». */}
                        <Button
                            type="button"
                            variant="outline"
                            size="lg"
                            className="text-destructive-text hover:text-destructive-text max-md:aspect-square max-md:px-0"
                            aria-label="Prelievo"
                            title="Prelievo"
                            onClick={() => openNew("withdrawal")}
                        >
                            <Minus />
                            <span className="hidden md:inline">Prelievo</span>
                        </Button>
                        <Button
                            type="button"
                            size="lg"
                            className="max-md:aspect-square max-md:px-0"
                            aria-label="Aggiunta"
                            title="Aggiunta"
                            onClick={() => openNew("deposit")}
                        >
                            <Plus />
                            <span className="hidden md:inline">Aggiunta</span>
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
            {isMobile ? (
                // Sul telefono un riquadro solo: il saldo in grande, i tre totali del periodo su una riga.
                // I quattro riquadri della versione larga prendevano metà schermo e alla lista restava
                // un movimento alla volta.
                <section aria-label="Riepilogo cassa" className="rounded-lg border bg-card px-3 py-2.5 shadow-xs">
                    <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm text-muted-foreground">Saldo oggi</span>
                        <span className="text-xl font-semibold text-primary-text tabular-nums">
                            {summary.isLoading ? "…" : money(summary.data?.balance)}
                        </span>
                    </div>
                    <dl className="mt-1.5 grid grid-cols-3 gap-2 border-t pt-1.5 text-sm">
                        {[
                            { label: "Incassi", value: incomeAmount, className: "" },
                            {
                                label: "Aggiunte",
                                value: totals?.deposit.amount,
                                className: "text-emerald-700 dark:text-emerald-400",
                            },
                            { label: "Prelievi", value: totals?.withdrawal.amount, className: "text-destructive-text" },
                        ].map((item) => (
                            <div key={item.label} className="min-w-0">
                                <dt className="text-xs text-muted-foreground">{item.label}</dt>
                                <dd className={cn("truncate font-medium tabular-nums", item.className)}>
                                    {isPeriodLoading ? "…" : money(item.value)}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </section>
            ) : (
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
                            isLoading={isPeriodLoading}
                        />
                        <CardDashboard
                            text="Aggiunte del periodo"
                            mobileText="Aggiunte"
                            icon={CirclePlus}
                            iconColor="text-emerald-600 dark:text-emerald-400"
                            number={money(totals?.deposit.amount)}
                            isLoading={isPeriodLoading}
                        />
                        <CardDashboard
                            text="Prelievi del periodo"
                            mobileText="Prelievi"
                            icon={CircleMinus}
                            iconColor="text-destructive"
                            number={money(totals?.withdrawal.amount)}
                            isLoading={isPeriodLoading}
                        />
                    </div>
                </div>
            )}

            {isMobile ? (
                // Sul telefono restano a vista la ricerca e le frecce del mese; date e tipo stanno nel
                // pannello «Filtri», come negli Interventi (prima occupavano tre righe sopra la lista).
                <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-2">
                        <RefreshButton onRefresh={reloadAll} isRefreshing={isLoading} />
                        <SearchInput
                            value={searchText}
                            onValueChange={setSearchText}
                            placeholder="Cerca movimento..."
                        />
                        <MobileFiltersSheet
                            activeCount={(kindFilter === "all" ? 0 : 1) + (hasPeriodParams ? 1 : 0)}
                            onReset={() =>
                                updateParams({
                                    [listUrlParams.dateFrom]: null,
                                    [listUrlParams.dateTo]: null,
                                    [kindParam]: null,
                                })
                            }
                        >
                            <MobileFilterField label="Tipo">{kindSelect("sheet")}</MobileFilterField>
                            {dateRange("stacked")}
                        </MobileFiltersSheet>
                    </div>
                    {monthStepper("justify-between")}
                </div>
            ) : (
                <div className="flex flex-wrap items-center gap-2 sm:gap-3">
                    <RefreshButton onRefresh={reloadAll} isRefreshing={isLoading} />
                    <SearchInput value={searchText} onValueChange={setSearchText} placeholder="Cerca movimento..." />
                    {dateRange()}
                    {monthStepper()}
                    {kindSelect()}
                </div>
            )}

            <div className="flex min-h-0 flex-1 flex-col gap-4">
                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-y-auto">
                    <EntityTable
                        tableKey={tableKey}
                        columns={columns}
                        rows={rows}
                        getRowKey={(row) => row.id}
                        emptyMessage={emptyMessage}
                        getRowActions={isPhoneList ? getPhoneRowActions : getRowActions}
                        phoneCard={cashPhoneCard}
                        getPhoneGroupLabel={cashDayGroup}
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
