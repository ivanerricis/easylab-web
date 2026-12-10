import { useIsMobile } from "@/hooks/use-mobile";
import { maxRowsPerRequest, type AccumulateOptions } from "@/hooks/usePaginatedRows";
import { allTableRowsPageSize } from "@/lib/theme";

/** Sotto questa larghezza gli elenchi sono schede (`sm:hidden` di `EntityCardList`). */
export const PHONE_LIST_BREAKPOINT = 640;

/** Quante righe porta ogni richiesta con «Tutte»: il blocco che si aggiunge a ogni scorrimento. */
export const accumulatedChunkSize = 100;

type UseListAccumulationOptions = {
    /**
     * Sul telefono le schede si accumulano con «Carica altri» anche con le righe per pagina normali.
     * Solo per le liste che hanno la pagina nell'indirizzo; le altre accumulano solo con «Tutte».
     */
    onPhone?: boolean;
};

/**
 * Le righe che si accumulano invece di sostituirsi pagina per pagina: «Tutte» sul desktop (scorrimento
 * continuo, 100 righe a richiesta) e, dove richiesto, il «Carica altri» del telefono (un blocco di
 * `pageSize` righe).
 *
 * «Tutte» non è mai un numero di righe da chiedere al server (`allTableRowsPageSize` è solo il valore
 * che la preferenza salvata usa come segno): prima voleva dire una richiesta sola fino a 5000 righe,
 * con il resto tagliato in silenzio. Ora le righe arrivano a blocchi mentre si scorre, e non c'è un tetto.
 *
 * La pagina (`?page=3`) resta la fonte, ma in questa modalità vuol dire «i primi tre blocchi»: si
 * chiede al server la pagina 1 con tre volte le righe. Così tornando indietro da una scheda
 * l'indirizzo riporta tutte le righe già caricate e il ripristino dello scorrimento trova il punto
 * giusto; un cambio di ricerca, filtro o ordinamento toglie già `page` dall'indirizzo
 * (`useListUrlState`), quindi si riparte dal primo blocco. Le righe per pagina salvate non cambiano.
 *
 * Restituisce la pagina e la dimensione da mettere nella richiesta e nella sua chiave, e `accumulate`
 * da passare a `usePaginatedRows` (assente in modalità a pagine, che resta come prima).
 */
export const useListAccumulation = (
    currentPage: number,
    pageSize: number,
    setCurrentPage: (page: number) => void,
    { onPhone = false }: UseListAccumulationOptions = {}
) => {
    const isPhone = useIsMobile(PHONE_LIST_BREAKPOINT);
    const isAll = pageSize >= allTableRowsPageSize;
    const chunk = isAll ? accumulatedChunkSize : onPhone && isPhone ? pageSize : null;

    if (chunk === null) {
        return { fetchPage: currentPage, fetchPageSize: pageSize, accumulate: undefined };
    }

    const accumulate: AccumulateOptions = { chunk, urlPage: currentPage, setUrlPage: setCurrentPage };

    return {
        fetchPage: 1,
        // Un indirizzo con una pagina enorme (scritto a mano) non deve superare il tetto del server.
        fetchPageSize: Math.min(currentPage * chunk, Math.floor(maxRowsPerRequest / chunk) * chunk),
        accumulate,
    };
};
