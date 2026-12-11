import { useState } from "react";
import { listCustomerDevices } from "@/lib/api";
import type { CustomerDeviceDto, CustomerDeviceType } from "@/types/dtos";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { useTablePagination } from "@/hooks/useTablePagination";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";

export type CustomerDeviceTypeFilter = "all" | CustomerDeviceType;

/**
 * I dispositivi di un cliente per la quarta tab della sua scheda, con ricerca e filtro per tipo e
 * l'impaginazione del server come interventi e contratti accanto (vedi `useCustomerContracts`).
 * Per nome. Ricerca e tipo sono del server: la pagina mostrata deve essere quella giusta anche
 * quando i dispositivi sono più di una pagina.
 */
export const useCustomerDevicesList = (customerId: number) => {
    const [searchText, setSearchText] = useState("");
    const [typeFilter, setTypeFilter] = useState<CustomerDeviceTypeFilter>("all");
    // Una richiesta per pausa nella digitazione, non una per lettera.
    const search = useDebouncedValue(searchText.trim());
    const [pageSize, setPageSize] = useTableRowsPerPage("customer-devices");
    const { currentPage: page, setCurrentPage: setPage } = useTablePagination({
        resetDependencies: [search, typeFilter, pageSize],
    });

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
