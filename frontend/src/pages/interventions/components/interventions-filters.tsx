import { interventionDayGroup } from "@/lib/phoneCards";
import { parseSortOption } from "@/lib/tableSort";
import DateRangeFilter from "@/components/filters/date-range-filter";
import FilterSelect, { FILTERS_COMPACT_BREAKPOINT } from "@/components/filters/filter-select";
import MobileFiltersSheet, { MobileFilterField } from "@/components/filters/mobile-filters-sheet";
import MyInterventionsToggle from "@/components/filters/my-interventions-toggle";
import RefreshButton from "@/components/refresh-button";
import SearchInput from "@/components/search-input";
import { useIsMobile } from "@/hooks/use-mobile";
import type { ReactNode } from "react";
import { interventionTypeOptions } from "@/lib/interventions";
import { allInterventionStates, interventionStateLabels } from "@/lib/interventionStates";
import { ArrowUpDown, ListFilter, Tag } from "lucide-react";
import {
    DEFAULT_INTERVENTION_SORT_OPTION,
    interventionSortOptions,
    type InterventionSortOption,
    type InterventionStatusFilter,
    type InterventionTypeFilter,
} from "./types";

type InterventionsFiltersProps = {
    searchText: string;
    onSearchTextChange: (value: string) => void;
    statusFilter: InterventionStatusFilter;
    /** Lo stato con cui si apre la vista (quello scelto dall'utente, o di serie): il pallino conta lo scarto da qui. */
    defaultStatusFilter?: InterventionStatusFilter;
    onStatusFilterChange: (value: InterventionStatusFilter) => void;
    typeFilter: InterventionTypeFilter;
    /** Il tipo con cui si apre la vista (predefinito dell'utente, o «Tutti»). */
    defaultTypeFilter?: InterventionTypeFilter;
    onTypeFilterChange: (value: InterventionTypeFilter) => void;
    sortOption: InterventionSortOption;
    /** L'ordine con cui si apre la vista (predefinito dell'utente, o di serie). */
    defaultSortOption?: InterventionSortOption;
    onSortOptionChange: (value: InterventionSortOption) => void;
    dateFrom: string | undefined;
    onDateFromChange: (value: string | undefined) => void;
    dateTo: string | undefined;
    onDateToChange: (value: string | undefined) => void;
    onClearDates: () => void;
    /** Il collaboratore collegato all'account di chi guarda; `null` se non c'è, e il filtro non si offre. */
    myCollaboratorId: number | null;
    /** Il collaboratore per cui la lista è filtrata (dall'indirizzo): è «I miei interventi» se è `myCollaboratorId`. */
    collaboratorId: number | undefined;
    /** Il collaboratore con cui si apre la vista: il proprio se l'utente ha scelto «I miei» come predefinito. */
    defaultCollaboratorId?: number;
    onCollaboratorIdChange: (value: number | undefined) => void;
    /** Riporta filtri e ordinamento ai valori di serie (la ricerca resta): è il pulsante «Azzera» del pannello su telefono. */
    onReset?: () => void;
    onRefresh: () => void | Promise<unknown>;
    isRefreshing?: boolean;
    /** Il menu "Colonne", in fondo alla riga dei filtri. */
    columnsMenu?: ReactNode;
};

/**
 * Il filtro date di Interventi lavora sulla data di creazione (`created_at` sul server), non su
 * quella della colonna "Data/Orario": le etichette lo dicono, altrimenti chi filtra per il giorno
 * dell'intervento perde le righe senza capire perché.
 */
const createdDateLabels = {
    fromPlaceholder: "Creato dal",
    fromAriaLabel: "Creato dal",
    toPlaceholder: "Creato al",
    toAriaLabel: "Creato al",
};

/** Le sei voci del filtro "Stato", nell'ordine della legenda. */
const statusOptions = allInterventionStates.map((state) => ({ value: state, label: interventionStateLabels[state] }));

/**
 * "Completati" della dashboard porta a `?status=completed` (tutti i chiusi, qualunque chiusura): non è
 * fra le sei voci, ma compare nel menu quando è il valore attivo, così il filtro non resta senza testo.
 */
const closedOption = { value: "completed" as const, label: "Tutti i chiusi" };

const InterventionsFilters = ({
    searchText,
    onSearchTextChange,
    statusFilter,
    defaultStatusFilter = "all",
    onStatusFilterChange,
    typeFilter,
    defaultTypeFilter = "all",
    onTypeFilterChange,
    sortOption,
    defaultSortOption = DEFAULT_INTERVENTION_SORT_OPTION,
    onSortOptionChange,
    dateFrom,
    onDateFromChange,
    dateTo,
    onDateToChange,
    onClearDates,
    myCollaboratorId,
    collaboratorId,
    defaultCollaboratorId,
    onCollaboratorIdChange,
    onReset,
    onRefresh,
    isRefreshing,
    columnsMenu,
}: InterventionsFiltersProps) => {
    const isMobile = useIsMobile(FILTERS_COMPACT_BREAKPOINT);
    const activeFilters = [
        statusFilter !== defaultStatusFilter,
        typeFilter !== defaultTypeFilter,
        Boolean(dateFrom || dateTo),
        collaboratorId !== defaultCollaboratorId,
    ].filter(Boolean).length;
    const sortLabel = interventionSortOptions.find((option) => option.value === sortOption)?.label;

    const myInterventionsToggle = (className?: string) =>
        myCollaboratorId === null ? null : (
            <MyInterventionsToggle
                className={className}
                pressed={collaboratorId === myCollaboratorId}
                onPressedChange={(pressed) => onCollaboratorIdChange(pressed ? myCollaboratorId : undefined)}
            />
        );

    const statusControl = (variant?: "sheet") => (
        <FilterSelect
            value={statusFilter}
            onValueChange={onStatusFilterChange}
            options={statusFilter === "completed" ? [...statusOptions, closedOption] : statusOptions}
            allOption={{ value: "all", label: "Tutti gli stati" }}
            label="Filtra per stato"
            icon={ListFilter}
            variant={variant}
        />
    );
    const typeControl = (variant?: "sheet") => (
        <FilterSelect
            value={typeFilter}
            onValueChange={onTypeFilterChange}
            options={interventionTypeOptions}
            allOption={{ value: "all", label: "Tutti i tipi" }}
            label="Filtra per tipo"
            icon={Tag}
            variant={variant}
        />
    );
    const sortControl = (variant?: "sheet") => (
        <FilterSelect
            value={sortOption}
            onValueChange={onSortOptionChange}
            options={interventionSortOptions}
            label="Ordina per"
            icon={ArrowUpDown}
            variant={variant}
        />
    );

    return (
        // Refresh e ricerca stanno nella loro riga: se i filtri finissero sulla stessa riga
        // della ricerca (come con `flex-wrap` piatto), più filtri ci sono più la ricerca si
        // stringe per farci spazio — qui la sua larghezza dipende solo dal refresh accanto,
        // uguale su ogni pagina a elenco a prescindere da quanti filtri ha. Su mobile i filtri
        // veri e propri stanno dietro il pulsante "Filtri" (vedi `MobileFiltersSheet`).
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-1.5">
            <div className="flex items-center gap-2 sm:contents">
                <RefreshButton onRefresh={onRefresh} isRefreshing={isRefreshing} />
                <SearchInput
                    value={searchText}
                    onValueChange={onSearchTextChange}
                    // Il segnaposto è corto perché il campo è stretto; il nome per intero (quello che legge lo
                    // screen reader) elenca ciò che la ricerca del server trova davvero: vedi `matchingInterventionIds`.
                    placeholder="Cliente, telefono, ID..."
                    label="Cerca interventi per cliente, telefono, ID, dispositivo, problema o note"
                />
                {isMobile ? (
                    <MobileFiltersSheet
                        activeCount={activeFilters}
                        onReset={onReset}
                        canReset={activeFilters > 0 || sortOption !== defaultSortOption}
                    >
                        <MobileFilterField label="Stato">{statusControl("sheet")}</MobileFilterField>
                        <MobileFilterField label="Tipo">{typeControl("sheet")}</MobileFilterField>
                        {myCollaboratorId === null ? null : (
                            <MobileFilterField label="Collaboratore">
                                {myInterventionsToggle("w-full")}
                            </MobileFilterField>
                        )}
                        <MobileFilterField label="Ordina per">{sortControl("sheet")}</MobileFilterField>
                        <DateRangeFilter
                            layout="stacked"
                            stackedLabels={{ from: "Creato dal", to: "Creato al" }}
                            dateFrom={dateFrom}
                            onDateFromChange={onDateFromChange}
                            dateTo={dateTo}
                            onDateToChange={onDateToChange}
                            onClearDates={onClearDates}
                            fieldLabels={createdDateLabels}
                        />
                    </MobileFiltersSheet>
                ) : null}
            </div>

            {/* Su telefono l'ordinamento sta dentro il pannello: senza questa riga non si vedrebbe in che
                ordine è l'elenco finché non lo si apre. In ordine di data lo dicono i giorni fra le schede. */}
            {isMobile && sortLabel && !interventionDayGroup(parseSortOption(sortOption).key) ? (
                <p className="text-xs text-muted-foreground" data-testid="mobile-sort-summary">
                    Ordine: {sortLabel}
                </p>
            ) : null}

            {isMobile ? null : (
                <div className="flex flex-wrap items-center gap-2 sm:contents">
                    {statusControl()}
                    {typeControl()}
                    {sortControl()}
                    {myInterventionsToggle()}

                    {/* Date e "Colonne" vanno a capo insieme, e il gruppo si allarga fino al bordo
                        destro con "Colonne" in fondo (`ml-auto`). Prima erano due voci qualunque
                        della riga: a 1440px con la barra laterale aperta mancavano pochi pixel e
                        "Colonne" finiva da solo su una seconda riga, a sinistra. `flex-[1_0_auto]`
                        e non `flex-1`: con base zero il gruppo si farebbe stringere sulla prima
                        riga invece di andare a capo intero. */}
                    <div className="flex flex-[1_0_auto] items-center gap-1.5">
                        <DateRangeFilter
                            dateFrom={dateFrom}
                            onDateFromChange={onDateFromChange}
                            dateTo={dateTo}
                            onDateToChange={onDateToChange}
                            onClearDates={onClearDates}
                            fieldLabels={createdDateLabels}
                        />

                        {columnsMenu ? <div className="ml-auto hidden sm:block">{columnsMenu}</div> : null}
                    </div>
                </div>
            )}
        </div>
    );
};

export default InterventionsFilters;
