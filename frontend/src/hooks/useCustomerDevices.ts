import { listCustomerDevices } from "@/lib/api";
import type { CustomerDeviceDto } from "@/types/dtos";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { useTablePagination } from "@/hooks/useTablePagination";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";

/**
 * I dispositivi di un cliente per la quarta tab della sua scheda, con l'impaginazione del server
 * come interventi e contratti accanto (vedi `useCustomerContracts`). Per nome.
 */
export const useCustomerDevices = (customerId: number) => {
    const [pageSize, setPageSize] = useTableRowsPerPage("customer-devices");
    const { currentPage: page, setCurrentPage: setPage } = useTablePagination({ resetDependencies: [pageSize] });

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(page, pageSize, setPage);

    const devices = usePaginatedRows<CustomerDeviceDto>({
        fetchRows: (signal, override) =>
            listCustomerDevices({ page: fetchPage, pageSize: fetchPageSize, customerId, ...override, signal }),
        queryKey: [customerId, fetchPage, fetchPageSize],
        errorMessage: "Impossibile caricare i dispositivi del cliente",
        initialLoading: false,
        page: fetchPage,
        onPageOutOfRange: setPage,
        accumulate,
    });

    return { ...devices, page, setPage, pageSize, setPageSize };
};

export type CustomerDevicesList = ReturnType<typeof useCustomerDevices>;
