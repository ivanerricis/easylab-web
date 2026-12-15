import { listCustomerDevices } from "@/lib/api";
import type { CustomerDeviceSortBy } from "@/lib/api/customerDevices";
import { parseSortParams } from "@/lib/tableSort";
import type { CustomerDeviceDto } from "@/types/dtos";
import { usePaginatedRows, type AccumulateOptions } from "@/hooks/usePaginatedRows";
import {
    DEFAULT_CUSTOMER_DEVICE_SORT_OPTION,
    type CustomerDeviceCategoryFilter,
    type CustomerDeviceSortOption,
} from "../components/types";

/** I campi per cui l'API dei dispositivi dei clienti sa ordinare: vedi `parseSortParams`. */
const CUSTOMER_DEVICE_SORT_FIELDS: Record<CustomerDeviceSortBy, true> = {
    name: true,
    type: true,
    customer: true,
    model: true,
    serialNumber: true,
    installDate: true,
    createdAt: true,
};

type UseAllCustomerDevicesRowsParams = {
    /** Già rallentato dal chiamante (vedi `useUrlSearchText`): qui si cerca subito. */
    searchText: string;
    category: CustomerDeviceCategoryFilter;
    sortOption: CustomerDeviceSortOption;
    currentPage: number;
    pageSize: number;
    /** Chiamato con l'ultima pagina valida quando `currentPage` la supera. Vedi `usePaginatedRows`. */
    onPageOutOfRange?: (lastPage: number) => void;
    /** Con «Tutte» e sul telefono le righe si accumulano: vedi `useListAccumulation`. */
    accumulate?: AccumulateOptions;
};

/** I dispositivi di tutti i clienti (senza `customerId`), con categoria, ricerca e ordinamento del server. */
export const useAllCustomerDevicesRows = ({
    searchText,
    category,
    sortOption,
    currentPage,
    pageSize,
    onPageOutOfRange,
    accumulate,
}: UseAllCustomerDevicesRowsParams) => {
    const { sortBy, sortOrder } = parseSortParams(
        sortOption,
        CUSTOMER_DEVICE_SORT_FIELDS,
        DEFAULT_CUSTOMER_DEVICE_SORT_OPTION
    );
    const params = {
        page: currentPage,
        pageSize,
        search: searchText || undefined,
        type: category,
        sortBy,
        sortOrder,
    };
    const { rows, totalItems, totalPages, isLoading, isInitialLoading, isRefetching, error, reload, loadMore } =
        usePaginatedRows<CustomerDeviceDto>({
            fetchRows: (signal, override) => listCustomerDevices({ ...params, ...override, signal }),
            // Costruita dagli stessi parametri della richiesta: vedi `usePaginatedRows`.
            queryKey: Object.values(params),
            errorMessage: "Impossibile caricare i dispositivi dei clienti",
            page: currentPage,
            onPageOutOfRange,
            accumulate,
        });

    return {
        deviceRows: rows,
        totalItems,
        totalPages,
        isLoading,
        isInitialLoading,
        isRefetching,
        /** L'ultimo caricamento fallito, per la tabella ("Riprova"): vedi `error` in `usePaginatedRows`. */
        loadError: error,
        loadDevices: reload,
        loadMore,
    };
};
