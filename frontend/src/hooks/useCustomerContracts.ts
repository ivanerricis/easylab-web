import { useState } from "react";
import { listContracts } from "@/lib/api";
import type { ContractDto, ContractEffectiveStatus } from "@/types/dtos";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { useTablePagination } from "@/hooks/useTablePagination";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";

export type CustomerContractStatusFilter = "all" | ContractEffectiveStatus;

/**
 * I contratti di un cliente per la terza tab della sua scheda, con filtro per stato e impaginazione
 * del server come gli interventi accanto (vedi `useInterventionsOf`): stando nella
 * stessa riga di tab devono comportarsi allo stesso modo. Dal più recente.
 */
export const useCustomerContracts = (customerId: number) => {
    const [statusFilter, setStatusFilter] = useState<CustomerContractStatusFilter>("all");
    const [pageSize, setPageSize] = useTableRowsPerPage("customer-contracts");
    const { currentPage: page, setCurrentPage: setPage } = useTablePagination({
        resetDependencies: [statusFilter, pageSize],
    });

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
