import { listCustomerDevices } from "@/lib/api";
import type { CustomerDeviceDto, CustomerDeviceType } from "@/types/dtos";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { readEnumParam, useListUrlState, useUrlSearchText } from "@/hooks/useListUrlState";
import { customerDeviceTypeOptions } from "@/lib/customerDevices";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";

export type CustomerDeviceTypeFilter = "all" | CustomerDeviceType;

const typeFilters: CustomerDeviceTypeFilter[] = ["all", ...customerDeviceTypeOptions.map((option) => option.value)];

/**
 * I dispositivi di un cliente per la quarta tab della sua scheda, con ricerca e filtro per tipo e
 * l'impaginazione del server come interventi e contratti accanto (vedi `useCustomerContracts`).
 * Per nome. Ricerca e tipo sono del server: la pagina mostrata deve essere quella giusta anche
 * quando i dispositivi sono più di una pagina. Nell'indirizzo con nomi suoi (`deviceQ`,
 * `deviceType`, `devicePage`).
 */
export const useCustomerDevicesList = (customerId: number) => {
    const {
        searchParams,
        updateParams,
        currentPage: page,
        setCurrentPage: setPage,
        resetPage,
    } = useListUrlState({ pageKey: "devicePage" });
    const committedSearchText = searchParams.get("deviceQ") ?? "";
    // Una richiesta per pausa nella digitazione, non una per lettera. Il taglio degli spazi vale solo
    // per la richiesta: nell'indirizzo va il testo com'è, o il campo perderebbe lo spazio appena scritto.
    const [searchText, setSearchText] = useUrlSearchText(committedSearchText, (value) =>
        updateParams({ deviceQ: value })
    );
    const search = committedSearchText.trim();
    const typeFilter = readEnumParam(searchParams, "deviceType", typeFilters, "all");
    const setTypeFilter = (value: CustomerDeviceTypeFilter) =>
        updateParams({ deviceType: value === "all" ? null : value });
    const [pageSize, setStoredPageSize] = useTableRowsPerPage("customer-devices");
    const setPageSize = (value: typeof pageSize) => {
        setStoredPageSize(value);
        resetPage();
    };

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(page, pageSize, setPage);

    const devices = usePaginatedRows<CustomerDeviceDto>({
        fetchRows: (signal, override) =>
            listCustomerDevices({
                page: fetchPage,
                pageSize: fetchPageSize,
                customerId,
                search: search || undefined,
                type: typeFilter,
                ...override,
                signal,
            }),
        queryKey: [customerId, fetchPage, fetchPageSize, search, typeFilter],
        errorMessage: "Impossibile caricare i dispositivi del cliente",
        initialLoading: false,
        page: fetchPage,
        onPageOutOfRange: setPage,
        accumulate,
    });

    return {
        ...devices,
        searchText,
        setSearchText,
        typeFilter,
        setTypeFilter,
        // Il numero della tab è quello di tutti i dispositivi: con un filtro `totalItems` è quello filtrato.
        isFiltered: search !== "" || typeFilter !== "all",
        page,
        setPage,
        pageSize,
        setPageSize,
    };
};

export type CustomerDevicesList = ReturnType<typeof useCustomerDevicesList>;
