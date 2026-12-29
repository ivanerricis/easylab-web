import {
    Pagination,
    PaginationButton,
    PaginationContent,
    PaginationEllipsis,
    PaginationItem,
    PaginationNext,
    PaginationPrevious,
} from "@/components/ui/pagination";
import RowsPerPageSelect from "@/components/rows-per-page-select";
import StatusLegend from "@/components/status-legend";
import type { StatusLegendItem } from "@/lib/statusLegends";
import { useIsMobile } from "@/hooks/use-mobile";
import { PHONE_LIST_BREAKPOINT } from "@/hooks/useListAccumulation";
import { Button } from "@/components/ui/button";
import { getListScrollContainers, scrollListToTop } from "@/lib/listScroll";
import ScrollToTopButton from "@/components/scroll-to-top-button";
import { useCallback, useEffect, useRef, useState } from "react";
import { allTableRowsPageSize, type TableRowsPerPageKey } from "@/lib/theme";
import { Loader2 } from "lucide-react";

/** Quanto prima del fondo scatta il blocco successivo: si scorre senza vedere il vuoto. */
const LOAD_MORE_MARGIN_PX = 800;

/**
 * Lo stato delle righe che si accumulano (`loadMore` di `usePaginatedRows`): con «Tutte» e sul
 * telefono le righe arrivano a blocchi invece che a pagine.
 */
export type LoadMoreState = {
    hasMore: boolean;
    isLoading: boolean;
    /** L'ultimo blocco non è arrivato: lo scorrimento smette di riprovare da solo, resta il pulsante. */
    failed: boolean;
    /** Quante righe sono già in tabella. */
    loaded: number;
    onLoadMore: () => void | Promise<void>;
};

/**
 * Sotto questa larghezza conteggio, pagine e righe-per-pagina non hanno spazio per stare
 * affiancati con le etichette per esteso: stessa soglia dello switch tabella/schede di
 * `EntityTable`, perché questo controllo sta sempre appena sotto quella tabella.
 */
const PAGINATION_COMPACT_BREAKPOINT = 640;

/**
 * La larghezza del controllo sotto cui si passa alla forma compatta, qualunque sia la finestra.
 *
 * La soglia di finestra da sola non bastava: fra 640 e ~900px, con la barra laterale aperta, il
 * controllo è largo 488–620px, e la griglia a tre zone (`1fr auto 1fr`) dava al conteggio quello
 * che avanzava dopo pagine (281px) e selettore (175px) — a 768 esattamente 0,6px, e
 * "Visualizzati 1-10 di 6361" (157px) spariva del tutto. Per stare in piedi la griglia vuole due
 * lati da ~175px più la paginazione (fino a ~340px con sette pulsanti) più i due spazi: 720.
 */
const PAGINATION_COMPACT_CONTAINER_WIDTH = 720;

type TablePaginationProps = {
    currentPage: number;
    totalPages: number;
    totalItems: number;
    pageSize: number;
    onPageChange: (page: number) => void;
    /**
     * Quando c'è, in fondo a destra compare il selettore delle righe per pagina. È il punto
     * giusto in cui metterlo: questo componente è già sotto ogni tabella dell'app, mentre la
     * barra dei filtri esiste solo su tre pagine su dodici.
     */
    onPageSizeChange?: (pageSize: TableRowsPerPageKey) => void;
    /**
     * La legenda dei colori delle righe (card 87): sempre visibile, in una riga sopra il conteggio e
     * i controlli di pagina. È qui perché il componente sta già sotto ogni tabella colorata.
     */
    legend?: StatusLegendItem[];
    /**
     * Righe che si accumulano invece di sostituirsi (`loadMore` di `usePaginatedRows`, che c'è solo
     * con «Tutte» e, dove la lista lo prevede, sul telefono). Al posto delle pagine c'è il conteggio
     * «N di M» e il pulsante «Carica altri»; sul desktop le righe arrivano anche da sole scorrendo
     * (vedi `useLoadMoreOnScroll`), il pulsante resta per chi non scorre — la tastiera, o la rotella
     * ferma in fondo a una lista corta.
     */
    loadMore?: LoadMoreState;
};

/**
 * Chiede il blocco successivo quando la lista è scesa quasi fino all'ultima riga, e anche quando è
 * troppo corta per scorrere (altrimenti non ci sarebbe modo di scorrerla).
 *
 * Non è una sentinella dentro la tabella ma un ascolto dello scorrimento, come `ScrollToTopButton`:
 * così non serve far passare niente per le tabelle e per le loro varianti. La lista è il fratello
 * che precede il controllo (`getList`); la fine dei suoi contenuti si misura sui contenitori che
 * scorrono dentro di lei e, per quelli che la avvolgono (il `<main>` delle pagine di dettaglio),
 * sulla distanza fra il suo bordo basso e il loro.
 *
 * Una lista senza altezza (jsdom, o una scheda nascosta) non carica niente da sola.
 */
const useLoadMoreOnScroll = (
    isActive: boolean,
    loaded: number,
    onLoadMore: () => void | Promise<void>,
    getList: () => Element | null | undefined
) => {
    useEffect(() => {
        if (!isActive) {
            return;
        }

        const check = () => {
            const list = getList();

            if (!(list instanceof HTMLElement) || list.clientHeight === 0) {
                return;
            }

            const listBottom = list.getBoundingClientRect().bottom;
            const inner = [list, ...list.querySelectorAll<HTMLElement>('[data-slot="table-container"]')];
            const outer = getListScrollContainers(list).slice(1);
            const isNearEnd =
                inner.every(
                    (container) =>
                        container.scrollHeight - container.scrollTop - container.clientHeight <= LOAD_MORE_MARGIN_PX
                ) &&
                outer.every(
                    (container) => listBottom - container.getBoundingClientRect().bottom <= LOAD_MORE_MARGIN_PX
                ) &&
                listBottom - window.innerHeight <= LOAD_MORE_MARGIN_PX;

            if (isNearEnd) {
                void onLoadMore();
            }
        };

        check();
        document.addEventListener("scroll", check, { capture: true, passive: true });
        window.addEventListener("resize", check);

        return () => {
            document.removeEventListener("scroll", check, { capture: true });
            window.removeEventListener("resize", check);
        };
        // `loaded` rilancia il controllo a ogni blocco arrivato: se la lista è ancora corta, ne serve un altro.
    }, [isActive, loaded, onLoadMore, getList]);
};

const noop = () => {};

const getVisiblePages = (currentPage: number, totalPages: number) => {
    if (totalPages <= 5) {
        return Array.from({ length: totalPages }, (_, index) => index + 1);
    }

    if (currentPage <= 3) {
        return [1, 2, 3, "ellipsis", totalPages];
    }

    if (currentPage >= totalPages - 2) {
        return [1, "ellipsis", totalPages - 2, totalPages - 1, totalPages];
    }

    return [1, "ellipsis", currentPage - 1, currentPage, currentPage + 1, "ellipsis", totalPages];
};

const TablePagination = ({
    currentPage,
    totalPages,
    totalItems,
    pageSize,
    onPageChange,
    onPageSizeChange,
    legend,
    loadMore,
}: TablePaginationProps) => {
    // Sotto `sm` la lista numerata di pagine (fino a 7 pulsanti con "..." per le liste con
    // centinaia di pagine) non ci sta accanto a conteggio e selettore sulla stessa riga: qui
    // diventa "pagina/totale" tra le sole frecce, e le due etichette spariscono lasciando solo
    // i numeri. Prima le tre zone stavano impilate su tre righe sotto `sm` — corretto per
    // spazio, ma l'utente si aspettava la stessa riga unica del desktop.
    //
    // Conta la larghezza del controllo, non della finestra: vedi `PAGINATION_COMPACT_CONTAINER_WIDTH`.
    // Finché non è misurata (primo render, o jsdom che non impagina) vale la soglia di finestra.
    const isViewportCompact = useIsMobile(PAGINATION_COMPACT_BREAKPOINT);
    const isPhone = useIsMobile(PHONE_LIST_BREAKPOINT);
    const [containerWidth, setContainerWidth] = useState(0);
    const isCompact = containerWidth > 0 ? containerWidth < PAGINATION_COMPACT_CONTAINER_WIDTH : isViewportCompact;
    const rootRef = useRef<HTMLDivElement | null>(null);
    // Con la legenda il controllo è dentro un contenitore: è quello che sta subito dopo la lista.
    const wrapperRef = useRef<HTMLDivElement | null>(null);
    const resizeObserverRef = useRef<ResizeObserver | null>(null);

    // Un ref a callback e non un effetto: il controllo non esiste finché la lista è vuota
    // (`return null` qui sotto), quindi un effetto al montaggio troverebbe il ref ancora vuoto e
    // non ripartirebbe più quando il controllo compare.
    const setRootRef = useCallback((element: HTMLDivElement | null) => {
        rootRef.current = element;
        resizeObserverRef.current?.disconnect();
        resizeObserverRef.current = null;

        if (!element || typeof ResizeObserver === "undefined") {
            return;
        }

        const observer = new ResizeObserver(() => setContainerWidth(element.getBoundingClientRect().width));
        observer.observe(element);
        resizeObserverRef.current = observer;
        setContainerWidth(element.getBoundingClientRect().width);
    }, []);

    // La lista sta sempre subito prima di questo controllo, nello stesso contenitore: è la
    // forma di tutte le pagine con una tabella. Vedi `scrollListToTop`.
    const getList = useCallback(() => (wrapperRef.current ?? rootRef.current)?.previousElementSibling, []);
    const changePage = (page: number) => {
        onPageChange(page);

        const list = getList();
        if (list) {
            scrollListToTop(list);
        }
    };

    // Sul telefono il blocco successivo si chiede col pulsante: lì la lista scorre dentro la pagina intera.
    useLoadMoreOnScroll(
        loadMore != null && !isPhone && loadMore.hasMore && !loadMore.isLoading && !loadMore.failed,
        loadMore?.loaded ?? 0,
        loadMore?.onLoadMore ?? noop,
        getList
    );

    if (totalItems <= 0) {
        return null;
    }

    // Mentre arriva il blocco successivo (scorrendo o col pulsante) un'etichetta appoggiata sul bordo
    // basso della lista dice che le righe stanno arrivando: il conteggio cambia solo a blocco arrivato,
    // e la rotellina del pulsante da sola si notava poco. Posizionata in assoluto sopra il fondo, così
    // non entra nella lista (che è il fratello precedente, vedi `getList`) e non sposta niente.
    const loadingMoreLabel = loadMore?.isLoading ? (
        <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-6 flex -translate-x-1/2 items-center gap-2 rounded-(--radius-pill) border bg-background px-3 py-1.5 text-sm text-muted-foreground shadow-md">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Caricamento altre righe…
        </div>
    ) : null;

    const loadMoreButton = loadMore?.hasMore ? (
        <Button
            type="button"
            variant="outline"
            disabled={loadMore.isLoading}
            onClick={() => void loadMore.onLoadMore()}
        >
            {loadMore.isLoading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
            Carica altri
        </Button>
    ) : null;

    if (loadMore && isPhone) {
        // Niente legenda qui: sul telefono il badge delle schede dice già cosa vuol dire il colore.
        // Niente scorrimento in cima: le schede nuove arrivano sotto quelle già lette.
        return (
            <div className="relative flex items-center justify-between gap-3">
                {loadingMoreLabel}
                <p role="status" className="min-w-0 truncate text-sm text-muted-foreground">
                    {loadMore.loaded} di {totalItems}
                </p>
                {loadMoreButton}
            </div>
        );
    }

    const startItem = (currentPage - 1) * pageSize + 1;
    const endItem = Math.min(currentPage * pageSize, totalItems);
    const visiblePages = getVisiblePages(currentPage, totalPages);

    const controls = (
        // Tre zone: conteggio a sinistra, controlli di pagina al centro, selettore a destra.
        // In forma estesa è una griglia e non `justify-between`, perché con le colonne laterali
        // a `1fr` la paginazione resta centrata sulla tabella anche quando i due lati hanno
        // larghezze diverse (ed è il caso normale: "Visualizzati 1-10 di 16" contro il
        // select). In forma compatta bastano tre elementi in riga: la versione compatta di conteggio
        // e paginazione è già abbastanza stretta da stare affiancata al selettore.
        <div
            ref={setRootRef}
            className={
                isCompact
                    ? "relative flex items-center justify-between gap-2"
                    : "relative grid grid-cols-[1fr_auto_1fr] items-center gap-4"
            }
        >
            {legend ? null : loadingMoreLabel}
            {/* `role="status"` fa di questa riga l'annuncio dell'esito per chi usa uno screen
                reader: cambia da sola a ogni ricerca, filtro e cambio pagina, quindi è già la
                frase giusta ("Visualizzati 1-10 di 16") nel momento giusto. Senza, il
                contenuto della tabella si rinnovava in silenzio. La parola "Visualizzati"
                sparisce in versione compatta: il numero resta comunque annunciato — il
                troncamento è solo visivo, non tocca il testo letto dallo screen reader. */}
            <p role="status" className="min-w-0 truncate text-sm text-muted-foreground">
                {isCompact ? null : "Visualizzati "}
                {loadMore ? `${loadMore.loaded} di ${totalItems}` : `${startItem}-${endItem} di ${totalItems}`}
            </p>

            {/* `empty:hidden` evita che il contenitore vuoto (pagina unica) si porti dietro un
                gap in più in forma compatta; nella griglia resta visibile, altrimenti la cella
                vuota sparisce dalla griglia e il selettore scivola nella colonna centrale. */}
            <div className={isCompact ? "flex shrink-0 justify-center empty:hidden" : "flex shrink-0 justify-center"}>
                {loadMore ? (
                    loadMoreButton
                ) : totalPages <= 1 ? null : isCompact ? (
                    // Solo le frecce e "pagina/totale": la lista numerata (fino a 7 pulsanti
                    // con centinaia di pagine) non ci sta su una riga sotto `sm` insieme a
                    // conteggio e selettore.
                    <Pagination className="mx-0 w-auto">
                        <PaginationContent>
                            <PaginationItem>
                                <PaginationPrevious
                                    disabled={currentPage === 1}
                                    onClick={() => changePage(currentPage - 1)}
                                />
                            </PaginationItem>
                            <PaginationItem>
                                <span className="px-1 text-sm text-nowrap text-muted-foreground tabular-nums">
                                    {currentPage}/{totalPages}
                                </span>
                            </PaginationItem>
                            <PaginationItem>
                                <PaginationNext
                                    disabled={currentPage === totalPages}
                                    onClick={() => changePage(currentPage + 1)}
                                />
                            </PaginationItem>
                        </PaginationContent>
                    </Pagination>
                ) : (
                    // `w-auto` annulla il `w-full` di default di Pagination: a piena larghezza
                    // il `nav` rivendica tutta la colonna e si disallinea dagli altri due lati.
                    <Pagination className="mx-0 w-auto">
                        <PaginationContent>
                            <PaginationItem>
                                <PaginationPrevious
                                    disabled={currentPage === 1}
                                    onClick={() => changePage(currentPage - 1)}
                                />
                            </PaginationItem>

                            {visiblePages.map((page, index) => {
                                if (typeof page === "string") {
                                    return (
                                        <PaginationItem key={`ellipsis-${index}`}>
                                            <PaginationEllipsis />
                                        </PaginationItem>
                                    );
                                }

                                return (
                                    <PaginationItem key={page}>
                                        <PaginationButton
                                            isActive={page === currentPage}
                                            aria-label={`Vai alla pagina ${page}`}
                                            onClick={() => changePage(page)}
                                        >
                                            {page}
                                        </PaginationButton>
                                    </PaginationItem>
                                );
                            })}

                            <PaginationItem>
                                <PaginationNext
                                    disabled={currentPage === totalPages}
                                    onClick={() => changePage(currentPage + 1)}
                                />
                            </PaginationItem>
                        </PaginationContent>
                    </Pagination>
                )}
            </div>

            <div className={isCompact ? "flex shrink-0 justify-end empty:hidden" : "flex shrink-0 justify-end"}>
                {onPageSizeChange ? (
                    <RowsPerPageSelect
                        value={pageSize as TableRowsPerPageKey}
                        onValueChange={onPageSizeChange}
                        compact={isCompact}
                    />
                ) : null}
            </div>
        </div>
    );

    // Con «Tutte» non ci sono pagine da sfogliare e la lista può essere lunghissima (card 96).
    const scrollToTop = pageSize >= allTableRowsPageSize ? <ScrollToTopButton getList={getList} /> : null;

    if (!legend) {
        return (
            <>
                {controls}
                {scrollToTop}
            </>
        );
    }

    return (
        <div ref={wrapperRef} className="relative grid gap-2">
            {loadingMoreLabel}
            {scrollToTop}
            {/* Solo dove c'è la tabella: le schede su telefono (`sm:hidden`) dicono il significato
            nel badge, e la legenda lì occupava due righe del fondo fisso. */}
            <StatusLegend items={legend} className="max-sm:hidden" />
            {controls}
        </div>
    );
};

export default TablePagination;
