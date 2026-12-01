import { useIsMobile } from "@/hooks/use-mobile";

/** Sotto questa larghezza gli elenchi sono schede (`sm:hidden` di `EntityCardList`). */
export const PHONE_LIST_BREAKPOINT = 640;

/**
 * «Carica altri» sul telefono: le schede si accumulano invece di sostituirsi pagina per pagina.
 *
 * La pagina dell'indirizzo (`?page=3`) resta la fonte, ma sul telefono vuol dire «le prime tre
 * pagine»: si chiede al server la pagina 1 con tre volte le righe. Così tornando indietro da una
 * scheda l'indirizzo riporta tutte le righe già caricate e il ripristino dello scorrimento trova il
 * punto giusto; un cambio di ricerca, filtro o ordinamento toglie già `page` dall'indirizzo
 * (`useListUrlState`), quindi si riparte da 10. Le righe per pagina salvate non cambiano.
 */
export const usePhoneLoadMore = (currentPage: number, pageSize: number) => {
    const isPhone = useIsMobile(PHONE_LIST_BREAKPOINT);

    return isPhone
        ? { fetchPage: 1, fetchPageSize: currentPage * pageSize }
        : { fetchPage: currentPage, fetchPageSize: pageSize };
};
