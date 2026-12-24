import { listInterventions } from "@/lib/api";
import type { InterventionDto } from "@/types/dtos";
import type { InterventionStatusFilter } from "@/pages/interventions/components/types";
import { usePaginatedRows } from "@/hooks/usePaginatedRows";
import { useListAccumulation } from "@/hooks/useListAccumulation";
import { readEnumParam, useListUrlState } from "@/hooks/useListUrlState";
import { allInterventionStates } from "@/lib/interventionStates";
import { useTableRowsPerPage } from "@/hooks/useTableRowsPerPage";

const statusFilters: InterventionStatusFilter[] = ["all", ...allInterventionStates];

type UseInterventionsOfParams = {
    /** Di chi sono le due liste: il filtro che il server applica. */
    owner: { customerId: number } | { collaboratorId: number };
    /** Prefisso delle chiavi con cui si ricordano righe per pagina e colonne: `customer-interventions`. */
    tableKeyPrefix: "customer" | "collaborator";
    /** "del cliente", "del collaboratore": per i messaggi d'errore. */
    ownerLabel: string;
};

/**
 * Gli interventi di un cliente o di un collaboratore (quelli in laboratorio compresi), con il loro
 * filtro e la loro impaginazione. Filtro e impaginazione sono del server; stanno nell'indirizzo
 * (`status`, `page`), così restano dopo «Indietro» (vedi `useListUrlState`).
 *
 * Le schede di cliente e collaboratore avevano la stessa sessantina di righe copiate, con solo
 * `customerId` al posto di `collaboratorId`: la modifica del 2026-09-17 ("tab e filtro sulla
 * stessa riga") era andata fatta due volte.
 */
export const useInterventionsOf = ({ owner, tableKeyPrefix, ownerLabel }: UseInterventionsOfParams) => {
    const ownerId = "customerId" in owner ? owner.customerId : owner.collaboratorId;
    const {
        searchParams,
        updateParams,
        currentPage: interventionsPage,
        setCurrentPage: setInterventionsPage,
        resetPage,
    } = useListUrlState();
    const interventionStatusFilter = readEnumParam(searchParams, "status", statusFilters, "all");
    const setInterventionStatusFilter = (value: InterventionStatusFilter) =>
        updateParams({ status: value === "all" ? null : value });

    const [interventionsPageSize, setStoredPageSize] = useTableRowsPerPage(`${tableKeyPrefix}-interventions`);
    const setInterventionsPageSize = (value: typeof interventionsPageSize) => {
        setStoredPageSize(value);
        resetPage();
    };

    // Con «Tutte» le righe si accumulano scorrendo, a blocchi: vedi `useListAccumulation`.
    const { fetchPage, fetchPageSize, accumulate } = useListAccumulation(
        interventionsPage,
        interventionsPageSize,
        setInterventionsPage
    );

    const interventions = usePaginatedRows<InterventionDto>({
        fetchRows: (signal, override) =>
            listInterventions({
                page: fetchPage,
                pageSize: fetchPageSize,
                status: interventionStatusFilter,
                ...owner,
                ...override,
                signal,
            }),
        queryKey: [ownerId, fetchPage, fetchPageSize, interventionStatusFilter],
        errorMessage: `Impossibile caricare gli interventi ${ownerLabel}`,
        initialLoading: false,
        // D11: l'unica riga dell'ultima pagina eliminata non deve lasciare la tabella vuota
        // su una pagina che non esiste più.
        page: fetchPage,
        onPageOutOfRange: setInterventionsPage,
        accumulate,
    });

    return {
        interventions: {
            ...interventions,
            filter: interventionStatusFilter,
            setFilter: setInterventionStatusFilter,
            page: interventionsPage,
            setPage: setInterventionsPage,
            pageSize: interventionsPageSize,
            setPageSize: setInterventionsPageSize,
        },
        isLoading: interventions.isLoading,
    };
};

export type InterventionsLists = ReturnType<typeof useInterventionsOf>;
