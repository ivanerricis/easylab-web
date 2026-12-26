import { useListAccumulation } from "@/hooks/useListAccumulation";
import CreateEntityButton from "@/components/create-entity-button";
import PageHeader from "@/components/page-header";
import ColumnVisibilityMenu from "@/components/column-visibility-menu";
import { useColumnOrder } from "@/hooks/useColumnOrder";
import { useHiddenColumns } from "@/hooks/useHiddenColumns";
import { formatSortOption, parseSortOption, type TableSort } from "@/lib/tableSort";
import TablePagination from "@/components/table-pagination";
import { Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";
import { interventionColumns, labInterventionColumns } from "./components/intervention-columns";
import InterventionQuickFilters from "./components/intervention-quick-filters";
import InterventionsFilters from "./components/interventions-filters";
import InterventionsTable from "./components/interventions-table";
import {
    DEFAULT_INTERVENTION_SORT_OPTION,
    interventionSortOptions,
    interventionStatusFilters,
    interventionTypeFilters,
    type InterventionSortOption,
    type InterventionStatusFilter,
    type InterventionTypeFilter,
} from "./components/types";
import { fromLegacyInterventionValue } from "@/lib/interventions";
import { interventionLegend } from "@/lib/statusLegends";
import { useInterventionsRows } from "./hooks/useInterventionsRows";
import {
    listUrlParams,
    readDateParam,
    readEnumParam,
    useListUrlState,
    useUrlSearchText,
} from "@/hooks/useListUrlState";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";
import { usePageShortcut } from "@/hooks/usePageShortcut";
import { prefetchEditInterventionDialog, useInterventionRowActions } from "@/hooks/useInterventionRowActions";
import { lazyWithPrefetch, useHasBeenOpen, usePrefetchWhenIdle } from "@/lib/lazyDialog";
import { entityPaths } from "@/lib/entityPaths";
import { useCreateInterventionFlow } from "@/hooks/useCreateEntityFlow";
import { useAuth } from "@/components/use-auth";
import { useInterventionListDefaults } from "@/hooks/useInterventionListDefaults";

/**
 * Il collaboratore per cui filtrare, dall'indirizzo: un id intero positivo. `all` vuol dire «nessun
 * collaboratore» scritto di proposito (serve quando il predefinito dell'utente è «I miei interventi»
 * e si vuole vedere tutto); senza parametro, o con un valore non valido, vale il predefinito.
 */
const readCollaboratorParam = (searchParams: URLSearchParams, fallback: number | undefined) => {
    const raw = searchParams.get("collaborator");

    if (raw === "all") {
        return undefined;
    }

    const value = Number(raw);

    return Number.isInteger(value) && value > 0 ? value : fallback;
};

/**
 * I dialoghi di creazione e modifica si scaricano solo quando servono, non con la pagina (vedi
 * `lazyWithPrefetch`): quello di creazione già al passaggio del mouse o al focus su "Crea
 * nuovo…", entrambi a pagina ferma.
 */
const { Component: CreateInterventionDialog, prefetch: prefetchCreateInterventionDialog } = lazyWithPrefetch(
    () => import("@/components/dialogs/create/createInterventionDialog")
);
const prefetchInterventionDialogs = () => {
    prefetchCreateInterventionDialog();
    prefetchEditInterventionDialog();
};

const sortOptionValues = interventionSortOptions.map((option) => option.value);

const InterventionsPage = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    // I filtri con cui si apre l'elenco li sceglie l'utente (Impostazioni → Elenchi): un parametro
    // dell'indirizzo li batte sempre, e l'assenza del parametro vale il predefinito.
    const { defaults } = useInterventionListDefaults();
    const { searchParams, updateParams, currentPage, setCurrentPage, resetPage } = useListUrlState();
    const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
    usePageShortcut("n", () => setIsCreateDialogOpen(true));
    const hasOpenedCreateDialog = useHasBeenOpen(isCreateDialogOpen);
    // Filtri, ordinamento, ricerca e pagina stanno nell'indirizzo: vedi `useListUrlState`.
    // "status" è il nome che usa già la dashboard nei suoi collegamenti.
    const defaultTypeFilter: InterventionTypeFilter = defaults.type ?? "all";
    const typeFilter = readEnumParam(
        searchParams,
        "type",
        interventionTypeFilters,
        defaultTypeFilter,
        fromLegacyInterventionValue
    );
    // Senza uno stato scelto dall'utente, con il filtro Tipo = Laboratorio (che ha preso il posto della
    // vecchia pagina Report) si parte dagli aperti, come facevano i report. Il valore predefinito non si
    // scrive nell'indirizzo, l'altro sì (anche "Tutti gli stati", che da solo non c'è nell'indirizzo).
    const isLabView = typeFilter === "lab";
    const defaultStatusFilter: InterventionStatusFilter = defaults.status ?? (isLabView ? "open" : "all");
    const statusParam = readEnumParam(
        searchParams,
        "status",
        interventionStatusFilters,
        defaultStatusFilter,
        fromLegacyInterventionValue
    );
    // `?billing=to_invoice` era il collegamento della card "Da fatturare" della dashboard prima della
    // 0054: i link salvati valgono ancora come `?status=to_invoice` (lo stato nell'indirizzo vince).
    const legacyBilling = searchParams.get("billing") === "to_invoice";
    const statusFilter: InterventionStatusFilter =
        legacyBilling && (statusParam === "all" || searchParams.get("status") === null) ? "to_invoice" : statusParam;
    const defaultSortOption = defaults.sort ?? DEFAULT_INTERVENTION_SORT_OPTION;
    const sortOption = readEnumParam(searchParams, listUrlParams.sort, sortOptionValues, defaultSortOption);
    const dateFrom = readDateParam(searchParams, listUrlParams.dateFrom);
    const dateTo = readDateParam(searchParams, listUrlParams.dateTo);
    // «I miei interventi» scrive qui l'id del collaboratore dell'account: nell'indirizzo come gli altri
    // filtri, quindi sopravvive a «Indietro» e si può mandare come link.
    // Con «Apri con I miei interventi» il predefinito è il collaboratore dell'account (se ne ha uno).
    const myCollaboratorId = user?.collaboratorId ?? null;
    const defaultCollaboratorId = defaults.mine && myCollaboratorId !== null ? myCollaboratorId : undefined;
    const collaboratorId = readCollaboratorParam(searchParams, defaultCollaboratorId);
    const committedSearchText = searchParams.get(listUrlParams.search) ?? "";
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ [listUrlParams.search]: value })
    );
    const [pageSize, setStoredPageSize] = useTableRowsPerPage("interventions");
    // Con «Tutte» (e sul telefono) le righe si accumulano invece di cambiare pagina: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(currentPage, pageSize, setCurrentPage, {
        onPhone: true,
    });
    // Due insiemi di colonne (interventi e laboratorio), ciascuno con le sue preferenze: i due hook si
    // chiamano sempre tutti e due e se ne usa uno, così nascoste, ordine e larghezze non si mescolano.
    const standardHidden = useHiddenColumns("interventions", interventionColumns);
    const labHidden = useHiddenColumns("interventions-lab", labInterventionColumns);
    const { hiddenColumnKeys, setColumnVisible, showAllColumns } = isLabView ? labHidden : standardHidden;
    // L'ordine delle colonne vale per tabella e menu insieme: entrambi ricevono `orderedColumns`.
    const standardOrder = useColumnOrder("interventions", interventionColumns);
    const labOrder = useColumnOrder("interventions-lab", labInterventionColumns);
    const { orderedColumns, moveColumn, moveColumnBy, resetColumnOrder, isCustomOrder } = isLabView
        ? labOrder
        : standardOrder;
    const {
        interventionRows,
        totalItems,
        totalPages,
        isLoading,
        isInitialLoading,
        isRefetching,
        loadError,
        loadInterventions,
        loadMore,
    } = useInterventionsRows({
        searchText: committedSearchText,
        statusFilter,
        typeFilter,
        sortOption,
        dateFrom,
        dateTo,
        collaboratorId,
        currentPage: fetchPage,
        pageSize: fetchPageSize,
        onPageOutOfRange: setCurrentPage,
        accumulate,
    });

    const { getRowActions, dialogs: rowActionDialogs } = useInterventionRowActions({
        onChanged: loadInterventions,
    });

    usePrefetchWhenIdle(prefetchInterventionDialogs);

    const handleSortOptionChange = (value: InterventionSortOption) =>
        updateParams({ [listUrlParams.sort]: value === defaultSortOption ? null : value });

    // Dalle intestazioni arrivano solo le coppie campo/verso che le colonne dichiarano, e sono
    // tutte fra le opzioni del menu: il cast non allarga niente.
    const handleTableSortChange = (nextSort: TableSort) =>
        handleSortOptionChange(formatSortOption(nextSort) as InterventionSortOption);

    const setPageSize = (nextPageSize: typeof pageSize) => {
        setStoredPageSize(nextPageSize);
        resetPage();
    };

    // Niente try/catch: l'errore lo mostra il dialogo, che resta aperto. Qui c'era un
    // `toast.error` seguito da `throw`, e ogni errore compariva due volte.
    const handleCreateIntervention = useCreateInterventionFlow(loadInterventions);

    const handleOpenIntervention = (id: number) => {
        navigate(entityPaths.intervention(id));
    };

    // Torna alla lista com'è all'apertura, cioè con i filtri predefiniti dell'utente (Impostazioni → Elenchi):
    // via ricerca, stato, tipo, date e «I miei» tolti dall'indirizzo; l'ordinamento resta
    // (è una scelta di lettura, non un filtro) e la pagina riparte dalla prima. Tutto in una sola chiamata:
    // più `updateParams` di fila nello stesso gestore si sovrascrivono (vedi `DateRangeFilter`).
    const handleResetFilters = () =>
        updateParams({
            [listUrlParams.search]: null,
            status: null,
            billing: null,
            type: null,
            collaborator: null,
            [listUrlParams.dateFrom]: null,
            [listUrlParams.dateTo]: null,
        });

    // «Azzera» del pannello su telefono: i filtri come `handleResetFilters`, in più l'ordinamento torna al
    // predefinito. La ricerca resta: è nel campo accanto, visibile, e si toglie con la sua X.
    const handleResetFiltersAndSort = () =>
        updateParams({
            status: null,
            billing: null,
            type: null,
            collaborator: null,
            [listUrlParams.dateFrom]: null,
            [listUrlParams.dateTo]: null,
            [listUrlParams.sort]: null,
        });

    const handleTypeFilterChange = (value: InterventionTypeFilter) =>
        updateParams({ type: value === defaultTypeFilter ? null : value });

    // Se il predefinito è «I miei», «Tutti» non si può esprimere con l'assenza del parametro: si scrive `all`.
    const handleCollaboratorIdChange = (value: number | undefined) => {
        if (value === defaultCollaboratorId) {
            updateParams({ collaborator: null });
        } else {
            updateParams({ collaborator: value === undefined ? "all" : String(value) });
        }
    };

    const handleStatusFilterChange = (value: InterventionStatusFilter) => {
        // Il vecchio `billing` va tolto insieme: altrimenti "Tutti gli stati" lo rileggerebbe come da fatturare.
        updateParams({ status: value === defaultStatusFilter ? null : value, billing: null });
    };

    // Tipo e stato in una sola chiamata, e scritti sempre per esteso: con un predefinito dell'utente «Tutti» non è
    // l'assenza del parametro.
    const handleQuickFilter = ({ type, status }: { type: InterventionTypeFilter; status: InterventionStatusFilter }) =>
        updateParams({ type, status, billing: null });

    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4 max-sm:h-auto">
            <>
                <PageHeader
                    title="Interventi"
                    action={
                        <CreateEntityButton
                            className="max-sm:hidden"
                            label="Crea intervento"
                            shortcut="n"
                            onClick={() => setIsCreateDialogOpen(true)}
                            onPointerEnter={prefetchCreateInterventionDialog}
                            onFocus={prefetchCreateInterventionDialog}
                        />
                    }
                />

                {hasOpenedCreateDialog ? (
                    <Suspense fallback={null}>
                        <CreateInterventionDialog
                            open={isCreateDialogOpen}
                            onOpenChange={setIsCreateDialogOpen}
                            onSubmit={handleCreateIntervention}
                            // Dall'elenco dei lavori in laboratorio si parte da un intervento in laboratorio.
                            initialType={isLabView ? "lab" : undefined}
                        />
                    </Suspense>
                ) : null}

                {rowActionDialogs}

                <InterventionsFilters
                    searchText={searchText}
                    onSearchTextChange={setSearchText}
                    statusFilter={statusFilter}
                    defaultStatusFilter={defaultStatusFilter}
                    onStatusFilterChange={handleStatusFilterChange}
                    typeFilter={typeFilter}
                    defaultTypeFilter={defaultTypeFilter}
                    onTypeFilterChange={handleTypeFilterChange}
                    sortOption={sortOption}
                    defaultSortOption={defaultSortOption}
                    onSortOptionChange={handleSortOptionChange}
                    dateFrom={dateFrom}
                    onDateFromChange={(value) => updateParams({ [listUrlParams.dateFrom]: value })}
                    dateTo={dateTo}
                    onDateToChange={(value) => updateParams({ [listUrlParams.dateTo]: value })}
                    onClearDates={() => updateParams({ [listUrlParams.dateFrom]: null, [listUrlParams.dateTo]: null })}
                    myCollaboratorId={myCollaboratorId}
                    collaboratorId={collaboratorId}
                    defaultCollaboratorId={defaultCollaboratorId}
                    onCollaboratorIdChange={handleCollaboratorIdChange}
                    onReset={handleResetFiltersAndSort}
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
                    onRefresh={loadInterventions}
                    isRefreshing={isLoading}
                />

                <InterventionQuickFilters
                    type={typeFilter}
                    status={statusFilter}
                    count={isLoading || loadError ? undefined : totalItems}
                    onSelect={handleQuickFilter}
                />

                <div className="flex min-h-0 flex-1 flex-col gap-4">
                    <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-y-auto">
                        <InterventionsTable
                            // Le larghezze delle colonne si leggono quando la tabella nasce: senza una tabella
                            // nuova, quelle di una vista finivano salvate nell'altra.
                            key={isLabView ? "lab" : "all"}
                            isInitialLoading={isInitialLoading}
                            isRefetching={isRefetching}
                            skeletonRowCount={pageSize}
                            columns={orderedColumns}
                            onColumnMove={moveColumn}
                            sort={parseSortOption(sortOption)}
                            onSortChange={handleTableSortChange}
                            hiddenColumnKeys={hiddenColumnKeys}
                            rows={interventionRows}
                            loadError={loadError}
                            onRetry={() => void loadInterventions()}
                            searchText={committedSearchText}
                            tableKey={isLabView ? "interventions-lab" : "interventions"}
                            hasActiveFilters={
                                statusFilter !== defaultStatusFilter ||
                                typeFilter !== defaultTypeFilter ||
                                dateFrom != null ||
                                dateTo != null ||
                                collaboratorId !== defaultCollaboratorId
                            }
                            onResetFilters={handleResetFilters}
                            onOpenIntervention={handleOpenIntervention}
                            getRowActions={getRowActions}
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
                        legend={interventionLegend}
                    />
                </div>
            </>
        </div>
    );
};

export default InterventionsPage;
