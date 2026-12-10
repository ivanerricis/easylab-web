import { usePaginatedRows, type AccumulateOptions, type PageOverride } from "@/hooks/usePaginatedRows";
import type { PaginatedResponse } from "@/lib/api/client";

type ListParams = {
    page: number;
    pageSize: number;
    search: string;
    signal: AbortSignal;
};

type UseSearchableRowsParams<TRow> = {
    /** La funzione di lista dell'entità: `listDevices`, `listIssues`, ... */
    fetchRows: (params: ListParams) => Promise<PaginatedResponse<TRow>>;
    /** Già rallentato dal chiamante (vedi `useUrlSearchText`): qui si cerca subito. */
    searchText: string;
    currentPage: number;
    pageSize: number;
    /** Messaggio mostrato se la richiesta fallisce. */
    errorMessage: string;
    /**
     * Chiamato con l'ultima pagina valida quando `currentPage` supera `totalPages` della
     * risposta (l'unica riga di quella pagina è stata eliminata, o un filtro ha ridotto i
     * risultati). Facoltativo: senza, resta il comportamento di prima. Vedi `usePaginatedRows`.
     */
    onPageOutOfRange?: (lastPage: number) => void;
    /** Con «Tutte» e sul telefono le righe si accumulano: vedi `useListAccumulation`. */
    accumulate?: AccumulateOptions;
};

/**
 * Le liste di anagrafica (dispositivi, difetti, tecnici, collaboratori) hanno tutte la
 * stessa forma: testo di ricerca, paginazione, un messaggio d'errore.
 *
 * Prima ogni entità aveva il proprio hook, identico agli altri a meno del nome della
 * funzione di lista e dei nomi dei campi restituiti (`deviceRows`/`loadDevices` invece di
 * `issueRows`/`loadIssues`). Quella differenza non aggiungeva niente — il chiamante può
 * rinominare in fase di destrutturazione — mentre ogni correzione al comportamento della
 * lista andava replicata su tutte le copie.
 */
export const useSearchableRows = <TRow>({
    fetchRows,
    searchText,
    currentPage,
    pageSize,
    errorMessage,
    onPageOutOfRange,
    accumulate,
}: UseSearchableRowsParams<TRow>) => {
    return usePaginatedRows<TRow>({
        fetchRows: (signal, override?: PageOverride) =>
            fetchRows({ page: currentPage, pageSize, search: searchText, ...override, signal }),
        queryKey: [currentPage, pageSize, searchText],
        errorMessage,
        page: currentPage,
        onPageOutOfRange,
        accumulate,
    });
};
