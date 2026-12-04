import FilterSelect, { FILTERS_COMPACT_BREAKPOINT } from "@/components/filters/filter-select";
import MobileFiltersSheet, { MobileFilterField } from "@/components/filters/mobile-filters-sheet";
import RefreshButton from "@/components/refresh-button";
import SearchInput from "@/components/search-input";
import { useIsMobile } from "@/hooks/use-mobile";
import type { ReactNode } from "react";
import { ArrowUpDown, Building2 } from "lucide-react";
import { customerKindOptions, customerSortOptions, type CustomerKindFilter, type CustomerSortOption } from "./types";

type CustomersFiltersProps = {
    searchText: string;
    onSearchTextChange: (value: string) => void;
    kindFilter: CustomerKindFilter;
    onKindFilterChange: (value: CustomerKindFilter) => void;
    sortOption: CustomerSortOption;
    onSortOptionChange: (value: CustomerSortOption) => void;
    onRefresh: () => void | Promise<unknown>;
    isRefreshing?: boolean;
    /** Il menu "Colonne", in fondo alla riga dei filtri. */
    columnsMenu?: ReactNode;
};

const CustomersFilters = ({
    searchText,
    onSearchTextChange,
    kindFilter,
    onKindFilterChange,
    sortOption,
    onSortOptionChange,
    onRefresh,
    isRefreshing,
    columnsMenu,
}: CustomersFiltersProps) => {
    const isMobile = useIsMobile(FILTERS_COMPACT_BREAKPOINT);

    const kindControl = (variant?: "sheet") => (
        <FilterSelect
            value={kindFilter}
            onValueChange={onKindFilterChange}
            options={customerKindOptions}
            allOption={{ value: "all", label: "Tutti i tipi" }}
            label="Filtra per tipo"
            icon={Building2}
            variant={variant}
        />
    );
    const sortControl = (variant?: "sheet") => (
        <FilterSelect
            value={sortOption}
            onValueChange={onSortOptionChange}
            options={customerSortOptions}
            label="Ordina per"
            icon={ArrowUpDown}
            variant={variant}
        />
    );

    return (
        // Come la barra dei contratti: refresh e ricerca nella loro riga, i filtri dietro "Filtri" su mobile.
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <div className="flex items-center gap-2 sm:contents">
                <RefreshButton onRefresh={onRefresh} isRefreshing={isRefreshing} />
                <SearchInput value={searchText} onValueChange={onSearchTextChange} placeholder="Cerca cliente..." />
                {isMobile ? (
                    <MobileFiltersSheet activeCount={kindFilter !== "all" ? 1 : 0}>
                        <MobileFilterField label="Tipo">{kindControl("sheet")}</MobileFilterField>
                        <MobileFilterField label="Ordina per">{sortControl("sheet")}</MobileFilterField>
                    </MobileFiltersSheet>
                ) : null}
            </div>

            {isMobile ? null : (
                <div className="flex flex-wrap items-center gap-2 sm:contents">
                    {kindControl()}
                    {sortControl()}
                    {/* Sempre sul bordo destro, come nelle liste di report e interventi. */}
                    {columnsMenu ? <div className="ml-auto hidden sm:block">{columnsMenu}</div> : null}
                </div>
            )}
        </div>
    );
};

export default CustomersFilters;
