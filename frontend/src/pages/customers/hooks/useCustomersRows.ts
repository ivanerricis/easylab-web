import { listCustomers } from "@/lib/api";
import type { CustomerSortBy } from "@/lib/api/customers";
import { parseSortParams } from "@/lib/tableSort";
import type { CustomerDto } from "@/types/dtos";
import { usePaginatedRows, type AccumulateOptions } from "@/hooks/usePaginatedRows";
import { DEFAULT_CUSTOMER_SORT_OPTION } from "../components/types";
import type { CustomerKindFilter, CustomerSortOption } from "../components/types";

/** I campi per cui l'API dei clienti sa ordinare: vedi `parseSortOption`. */
const CUSTOMER_SORT_FIELDS: Record<CustomerSortBy, true> = { createdAt: true, name: true };

type UseCustomersRowsParams = {
    /** Già rallentato dal chiamante (vedi `useUrlSearchText`): qui si cerca subito. */
    searchText: string;
    kindFilter: CustomerKindFilter;
    sortOption: CustomerSortOption;
    currentPage: number;
    pageSize: number;
    /** Chiamato con l'ultima pagina valida quando `currentPage` la supera. Vedi `usePaginatedRows`. */
    onPageOutOfRange?: (lastPage: number) => void;
    /** Con «Tutte» e sul telefono le righe si accumulano: vedi `useListAccumulation`. */
    accumulate?: AccumulateOptions;
};

export const useCustomersRows = ({
    searchText,
    kindFilter,
    sortOption,
    currentPage,
    pageSize,
    onPageOutOfRange,
    accumulate,
}: UseCustomersRowsParams) => {
    const { sortBy, sortOrder } = parseSortParams(sortOption, CUSTOMER_SORT_FIELDS, DEFAULT_CUSTOMER_SORT_OPTION);
    const params = {
        page: currentPage,
        pageSize,
        search: searchText,
        // "Tutti" non manda il parametro; resta comunque nella chiave, così cambiare filtro ricarica.
        kind: kindFilter === "all" ? undefined : kindFilter,
        sortBy,
        sortOrder,
    };
    const { rows, totalItems, totalPages, isLoading, isInitialLoading, isRefetching, error, reload, loadMore } =
        usePaginatedRows<CustomerDto>({
            fetchRows: (signal, override) => listCustomers({ ...params, ...override, signal }),
            // Costruita dagli stessi parametri della richiesta: vedi `usePaginatedRows`.
            queryKey: Object.values(params),
            errorMessage: "Impossibile caricare i clienti",
            page: currentPage,
            onPageOutOfRange,
            accumulate,
        });

    return {
        customerRows: rows,
        totalItems,
        totalPages,
        isLoading,
        isInitialLoading,
        isRefetching,
        /** L'ultimo caricamento fallito, per la tabella ("Riprova"): vedi `error` in `usePaginatedRows`. */
        loadError: error,
        loadCustomers: reload,
        loadMore,
    };
};
