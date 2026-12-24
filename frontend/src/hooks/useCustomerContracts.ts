import { listContracts } from "@/lib/api";
import type { ContractDto, ContractEffectiveStatus } from "@/types/dtos";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { readEnumParam, useListUrlState } from "@/hooks/useListUrlState";
import { contractEffectiveStatusOptions } from "@/lib/contracts";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";

export type CustomerContractStatusFilter = "all" | ContractEffectiveStatus;

const statusFilters: CustomerContractStatusFilter[] = [
    "all",
    ...contractEffectiveStatusOptions.map((option) => option.value),
];

/**
 * I contratti di un cliente per la terza tab della sua scheda, con filtro per stato e impaginazione
 * del server come gli interventi accanto (vedi `useInterventionsOf`): stando nella
 * stessa riga di tab devono comportarsi allo stesso modo. Dal più recente. Nell'indirizzo con
 * nomi suoi (`contractStatus`, `contractPage`).
 */
export const useCustomerContracts = (customerId: number) => {
    const {
        searchParams,
        updateParams,
        currentPage: page,
        setCurrentPage: setPage,
        resetPage,
    } = useListUrlState({ pageKey: "contractPage" });
    const statusFilter = readEnumParam(searchParams, "contractStatus", statusFilters, "all");
    const setStatusFilter = (value: CustomerContractStatusFilter) =>
        updateParams({ contractStatus: value === "all" ? null : value });
    const [pageSize, setStoredPageSize] = useTableRowsPerPage("customer-contracts");
    const setPageSize = (value: typeof pageSize) => {
        setStoredPageSize(value);
        resetPage();
    };

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(page, pageSize, setPage);

    const contracts = usePaginatedRows<ContractDto>({
        fetchRows: (signal, override) =>
            listContracts({
                page: fetchPage,
                pageSize: fetchPageSize,
                customerId,
                status: statusFilter,
                sortBy: "startDate",
                sortOrder: "desc",
                ...override,
                signal,
            }),
        queryKey: [customerId, fetchPage, fetchPageSize, statusFilter],
        errorMessage: "Impossibile caricare i contratti del cliente",
        initialLoading: false,
        page: fetchPage,
        onPageOutOfRange: setPage,
        accumulate,
    });

    return {
        ...contracts,
        filter: statusFilter,
        setFilter: setStatusFilter,
        page,
        setPage,
        pageSize,
        setPageSize,
    };
};

export type CustomerContractsList = ReturnType<typeof useCustomerContracts>;
