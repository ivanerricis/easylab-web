import FilterSelect, { FILTERS_COMPACT_BREAKPOINT } from "@/components/filters/filter-select";
import MobileFiltersSheet, { MobileFilterField } from "@/components/filters/mobile-filters-sheet";
import RefreshButton from "@/components/refresh-button";
import SearchInput from "@/components/search-input";
import { useIsMobile } from "@/hooks/use-mobile";
import { customerDeviceTypeOptions } from "@/lib/customerDevices";
import type { ReactNode } from "react";
import { ArrowUpDown, ListFilter } from "lucide-react";
import { customerDeviceSortOptions, type CustomerDeviceCategoryFilter, type CustomerDeviceSortOption } from "./types";

type CustomerDevicesFiltersProps = {
    searchText: string;
    onSearchTextChange: (value: string) => void;
    category: CustomerDeviceCategoryFilter;
    onCategoryChange: (value: CustomerDeviceCategoryFilter) => void;
    sortOption: CustomerDeviceSortOption;
    onSortOptionChange: (value: CustomerDeviceSortOption) => void;
    onRefresh: () => void | Promise<unknown>;
    isRefreshing?: boolean;
    /** Il menu "Colonne", in fondo alla riga dei filtri. */
    columnsMenu?: ReactNode;
};

const CustomerDevicesFilters = ({
    searchText,
    onSearchTextChange,
    category,
    onCategoryChange,
    sortOption,
    onSortOptionChange,
    onRefresh,
    isRefreshing,
    columnsMenu,
}: CustomerDevicesFiltersProps) => {
    const isMobile = useIsMobile(FILTERS_COMPACT_BREAKPOINT);

    const categoryControl = (variant?: "sheet") => (
        <FilterSelect
            value={category}
            onValueChange={onCategoryChange}
            options={customerDeviceTypeOptions}
            allOption={{ value: "all", label: "Tutte" }}
            label="Categoria"
            icon={ListFilter}
            variant={variant}
        />
    );
    const sortControl = (variant?: "sheet") => (
        <FilterSelect
            value={sortOption}
            onValueChange={onSortOptionChange}
            options={customerDeviceSortOptions}
            label="Ordina per"
            icon={ArrowUpDown}
            variant={variant}
        />
    );

    return (
        // Come la barra dei clienti: refresh e ricerca nella loro riga, i filtri dietro "Filtri" su mobile.
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
            <div className="flex items-center gap-2 sm:contents">
                <RefreshButton onRefresh={onRefresh} isRefreshing={isRefreshing} />
                <SearchInput
                    value={searchText}
                    onValueChange={onSearchTextChange}
                    placeholder="Cerca dispositivo o cliente..."
                />
                {isMobile ? (
                    <MobileFiltersSheet activeCount={category !== "all" ? 1 : 0}>
                        <MobileFilterField label="Categoria">{categoryControl("sheet")}</MobileFilterField>
                        <MobileFilterField label="Ordina per">{sortControl("sheet")}</MobileFilterField>
                    </MobileFiltersSheet>
                ) : null}
            </div>

            {isMobile ? null : (
                <div className="flex flex-wrap items-center gap-2 sm:contents">
                    {categoryControl()}
                    {sortControl()}
                    {/* Sempre sul bordo destro, come nelle altre liste. */}
                    {columnsMenu ? <div className="ml-auto hidden sm:block">{columnsMenu}</div> : null}
                </div>
            )}
        </div>
    );
};

export default CustomerDevicesFilters;
