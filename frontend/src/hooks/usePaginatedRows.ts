import { startTransition, useCallback, useEffect, useRef, useState, type DependencyList } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/api";
import type { PaginatedResponse } from "@/lib/api/client";
import { useLatestRequest } from "@/hooks/useLatestRequest";

/** La pagina e la dimensione da chiedere al posto di quelle del chiamante: vedi `fetchRows`. */
export type PageOverride = { page: number; pageSize: number };

/**
 * Modalità «accumula»: le righe si aggiungono invece di sostituirsi (vedi `useListAccumulation`).
 * `urlPage` e `setUrlPage` sono la pagina del chiamante (indirizzo o stato), che qui vale «quanti
 * blocchi sono caricati»: serve a ripristinare la lista dopo un «Indietro» e a non rifare la
 * richiesta quando è il caricamento di un blocco a spostarla.
 */
export type AccumulateOptions = {
    chunk: number;
    urlPage: number;
    setUrlPage: (page: number) => void;
};

type UsePaginatedRowsOptions<TRow> = {
    /**
     * Esegue la richiesta per i parametri correnti. Non serve memoizzarla: viene
     * letta da una ref, quindi è sempre la versione dell'ultimo render.
     *
     * Il `signal` va inoltrato alla funzione di lista, che lo passa ad axios: è quello che
     * permette di *annullare* davvero la richiesta superata invece di limitarsi a
     * ignorarne la risposta (vedi sotto).
     *
     * In modalità `accumulate` il secondo argomento, quando c'è, sostituisce `page` e `pageSize`
     * dei parametri del chiamante: è la richiesta del blocco successivo o dell'«Aggiorna».
     */
    fetchRows: (signal: AbortSignal, override?: PageOverride) => Promise<PaginatedResponse<TRow>>;
    /** Parametri che identificano la richiesta: al loro cambio la lista si ricarica. */
    queryKey: DependencyList;
    /** Messaggio mostrato se la richiesta fallisce. */
    errorMessage: string;
    /** Alcune pagine partono senza skeleton perché montano già con dei filtri. */
    initialLoading?: boolean;
    /**
     * La pagina richiesta, se il chiamante la tiene fuori da questo hook (nell'indirizzo, o
     * in uno stato suo). Facoltativa: senza, l'hook si comporta come prima e non guarda
     * mai `totalPages`.
     *
     * Con `onPageOutOfRange` permette di correggere da sé una pagina che non esiste più —
     * l'unica riga dell'ultima pagina eliminata, o un filtro che ha ridotto i risultati —
     * invece di restare su una tabella vuota con l'impaginazione sparita (`totalPages <= 1`
     * la nasconde, quindi da lì non si torna indietro).
     */
    page?: number;
    /** Chiamato con l'ultima pagina valida quando `page` supera `totalPages` della risposta. */
    onPageOutOfRange?: (lastPage: number) => void;
    /** Con «Tutte» (e sul telefono) le righe si accumulano: vedi `AccumulateOptions`. */
    accumulate?: AccumulateOptions;
    /** Chi identifica una riga, per non duplicarla se il blocco successivo la ripete. Di serie `row.id`. */
    getRowId?: (row: TRow) => unknown;
};

/**
 * Il tetto di righe che il server accetta in una richiesta (`maxPageSize` del backend). Serve solo a
 * non chiedere, ripristinando una lista molto lunga, più di quanto il server conceda.
 */
export const maxRowsPerRequest = 5000;

/** Aggiunge le righe nuove in coda, scartando quelle già presenti: nel frattempo ne possono essere nate altre. */
const appendUnique = <TRow>(current: TRow[], incoming: TRow[], getRowId: (row: TRow) => unknown) => {
    const knownIds = new Set(current.map(getRowId));
    const added = incoming.filter((row) => {
        const id = getRowId(row);

        return id === undefined || !knownIds.has(id);
    });

    return added.length === 0 ? current : [...current, ...added];
};

export const usePaginatedRows = <TRow>({
    fetchRows,
    queryKey,
    errorMessage,
    initialLoading = true,
    page,
    onPageOutOfRange,
    accumulate,
    getRowId = (row) => (row as { id?: unknown }).id,
}: UsePaginatedRowsOptions<TRow>) => {
    const [rows, setRows] = useState<TRow[]>([]);
    const [totalItems, setTotalItems] = useState(0);
    const [totalPages, setTotalPages] = useState(1);
    const [isLoading, setIsLoading] = useState(initialLoading);
    // Distingue il primo caricamento dalle ricariche successive: sono due stati che
    // vogliono due segnali diversi, e prima erano lo stesso `isLoading` per entrambi.
    const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
    // L'ultima richiesta è fallita: vedi `error` più sotto, nel valore restituito.
    const [loadError, setLoadError] = useState<string | null>(null);
    // Solo in modalità accumula: il blocco successivo è in arrivo, o l'ultimo tentativo è fallito.
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [loadMoreFailed, setLoadMoreFailed] = useState(false);

    const fetchRowsRef = useRef(fetchRows);
    const errorMessageRef = useRef(errorMessage);
    const pageRef = useRef(page);
    const onPageOutOfRangeRef = useRef(onPageOutOfRange);
    const accumulateRef = useRef(accumulate);
    const getRowIdRef = useRef(getRowId);
    // Le righe e il totale più recenti, per chi li legge fuori dal render (`loadMore`, `reload`).
    const rowsRef = useRef<TRow[]>([]);
    const totalItemsRef = useRef(0);
    const isBusyRef = useRef(false);
    // Le pagine che `loadMore` ha scritto nell'indirizzo e che l'indirizzo non ha ancora mostrato: il
    // cambio di chiave che ne segue non deve rifare la richiesta, le righe sono già in tabella. Più di
    // una, perché scorrendo veloce un blocco può arrivare prima che l'indirizzo mostri il precedente:
    // con una sola, la pagina 3 arrivata dopo che `loadMore` aveva già scritto la 4 sembrava una
    // navigazione dell'utente e ricaricava da capo 300 righe (visto nei test del browser).
    const appendedPagesRef = useRef(new Set<number>());

    // Dichiarato prima dell'effetto di caricamento così la ref è già aggiornata
    // quando quest'ultimo parte.
    useEffect(() => {
        fetchRowsRef.current = fetchRows;
        errorMessageRef.current = errorMessage;
        pageRef.current = page;
        onPageOutOfRangeRef.current = onPageOutOfRange;
        accumulateRef.current = accumulate;
        getRowIdRef.current = getRowId;
    });

    // Vale solo la richiesta più recente, e quella superata viene annullata: vedi `useLatestRequest`.
    const startRequest = useLatestRequest();

    const load = useCallback(
        async (isRefresh: boolean) => {
            const request = startRequest();
            const accumulating = accumulateRef.current;

            // «Aggiorna» e il dopo-modifica restano dov'è l'utente: stesse righe già caricate, non
            // solo il primo blocco. Il caricamento per cambio di chiave parte invece dai parametri del
            // chiamante, che sono già quelli giusti (pagina dell'indirizzo, o primo blocco dopo un filtro).
            const override: PageOverride | undefined =
                accumulating && isRefresh
                    ? {
                          page: 1,
                          pageSize: Math.min(
                              Math.max(1, Math.ceil(rowsRef.current.length / accumulating.chunk)) * accumulating.chunk,
                              Math.floor(maxRowsPerRequest / accumulating.chunk) * accumulating.chunk
                          ),
                      }
                    : undefined;

            isBusyRef.current = true;
            setIsLoading(true);
            setIsLoadingMore(false);
            setLoadMoreFailed(false);

            try {
                const response = await fetchRowsRef.current(request.signal, override);

                if (!request.isCurrent()) {
                    return;
                }

                rowsRef.current = response.items;
                totalItemsRef.current = response.totalItems;
                setRows(response.items);
                setTotalItems(response.totalItems);
                setTotalPages(response.totalPages);
                setLoadError(null);

                // La pagina chiesta non esiste più (`totalPages` è sempre almeno 1: vedi
                // `crudRouter.ts`): l'ultima riga della pagina è stata eliminata, o un filtro ha
                // ridotto i risultati. Il chiamante corregge la pagina, il che cambia la sua
                // `queryKey` e fa ripartire da sé un nuovo caricamento — qui non si rilancia
                // `reload` direttamente, altrimenti userebbe ancora la pagina vecchia.
                const requestedPage = pageRef.current;
                if (requestedPage != null && requestedPage > response.totalPages) {
                    onPageOutOfRangeRef.current?.(response.totalPages);
                }
            } catch (error) {
                if (!request.isCurrent()) {
                    return;
                }

                setLoadError(errorMessageRef.current);
                toast.error(getApiErrorMessage(error, errorMessageRef.current));
            } finally {
                if (request.isCurrent()) {
                    isBusyRef.current = false;
                    setIsLoading(false);
                    setHasLoadedOnce(true);
                }
            }
        },
        [startRequest]
    );

    const reload = useCallback(() => load(true), [load]);

    /**
     * Modalità accumula: chiede il blocco successivo e lo aggiunge in coda. Vale come ogni altra
     * richiesta (`startRequest`): un filtro cambiato mentre arriva la annulla e il blocco si scarta.
     * Non fa niente se un'altra richiesta è in corso o se le righe sono già tutte.
     */
    const loadMore = useCallback(async () => {
        const accumulating = accumulateRef.current;

        if (!accumulating || isBusyRef.current || rowsRef.current.length >= totalItemsRef.current) {
            return;
        }

        const request = startRequest();
        // Per eccesso, mai per difetto: se nel frattempo una riga è sparita, qualche riga già
        // caricata torna nel blocco e `appendUnique` la scarta, ma nessuna resta saltata.
        const nextPage = Math.floor(rowsRef.current.length / accumulating.chunk) + 1;

        isBusyRef.current = true;
        setIsLoadingMore(true);
        setLoadMoreFailed(false);

        try {
            const response = await fetchRowsRef.current(request.signal, {
                page: nextPage,
                pageSize: accumulating.chunk,
            });

            if (!request.isCurrent()) {
                return;
            }

            const merged = appendUnique(rowsRef.current, response.items, getRowIdRef.current);
            // Se il server non ha dato niente di nuovo il totale dichiarato non è raggiungibile: lo
            // si porta a quel che c'è, altrimenti lo scorrimento richiederebbe all'infinito.
            const nextTotal = merged === rowsRef.current ? merged.length : response.totalItems;

            rowsRef.current = merged;
            totalItemsRef.current = nextTotal;
            setRows(merged);
            setTotalItems(nextTotal);

            const loadedChunks = Math.ceil(merged.length / accumulating.chunk);
            appendedPagesRef.current.add(loadedChunks);
            accumulating.setUrlPage(loadedChunks);
        } catch (error) {
            if (!request.isCurrent()) {
                return;
            }

            setLoadMoreFailed(true);
            toast.error(getApiErrorMessage(error, errorMessageRef.current));
        } finally {
            if (request.isCurrent()) {
                isBusyRef.current = false;
                setIsLoadingMore(false);
            }
        }
    }, [startRequest]);

    useEffect(() => {
        // Il blocco appena aggiunto ha spostato la pagina dell'indirizzo, e con lei la chiave: le
        // righe sono già in tabella, rifare la richiesta le farebbe sfarfallare per niente. Le pagine
        // scritte prima di questa sono superate (React Router può unire gli aggiornamenti e mostrare
        // solo l'ultimo): restassero in attesa, una vera navigazione a una di loro non ricaricherebbe.
        const appendedPages = appendedPagesRef.current;
        const urlPage = accumulateRef.current?.urlPage;

        if (urlPage != null && appendedPages.has(urlPage)) {
            for (const appendedPage of appendedPages) {
                if (appendedPage <= urlPage) {
                    appendedPages.delete(appendedPage);
                }
            }
            return;
        }

        appendedPages.clear();

        startTransition(() => {
            void load(false);
        });
        // Le dipendenze sono fornite dal chiamante tramite queryKey.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, queryKey);

    return {
        rows,
        totalItems,
        totalPages,
        isLoading,
        /**
         * Primo caricamento: non c'è ancora niente in tabella, quindi ci va lo scheletro delle
         * righe — che occupa lo spazio che i dati occuperanno, invece di lasciare un vuoto che
         * poi salta.
         *
         * Non è `isLoading && !hasLoadedOnce` ma il solo `!hasLoadedOnce`, perché fra il
         * montaggio e il momento in cui la richiesta parte davvero c'è una finestra in cui
         * `isLoading` è ancora falso: misurata, dura un fotogramma sull'elenco report, ed è
         * quanto basta a far comparire "Nessun report disponibile." un istante prima dei dati.
         * Chi monta con `initialLoading: false` lo fa proprio perché la richiesta parte subito.
         */
        isInitialLoading: !hasLoadedOnce,
        /**
         * Ricarica con dati già in pagina: ricerca, filtro, cambio pagina, pulsante Aggiorna.
         * Qui i dati vecchi restano visibili e leggibili. Prima anche questo caso alzava un velo
         * sfocato su tutta la pagina, campo di ricerca compreso: digitando, il velo compariva a
         * ogni pausa di battitura (300ms di debounce) e rendeva il campo non cliccabile.
         */
        isRefetching: isLoading && hasLoadedOnce,
        /**
         * Il messaggio della pagina ("Impossibile caricare i report") se l'ultima richiesta è
         * fallita, `null` altrimenti; torna `null` alla prima risposta buona.
         *
         * Prima un errore lasciava solo il toast, che sparisce da solo: la tabella restava vuota
         * e diceva "Nessun report disponibile." — una lista vuota e una lista che non si è
         * potuta leggere erano indistinguibili, e senza un modo di riprovare se non ricaricare
         * l'applicazione. `EntityTable` lo mostra con un pulsante "Riprova" (`loadError`).
         * Le righe di prima, se c'erano, restano: vedi `EntityTable`.
         */
        error: loadError,
        /**
         * Ricarica la lista. In modalità accumula rifà la richiesta delle righe già caricate (non solo
         * del primo blocco), così dopo una modifica o «Aggiorna» la tabella non si accorcia.
         */
        reload,
        /**
         * Solo in modalità accumula, altrimenti `undefined`: tutto ciò che serve a chi disegna «Carica
         * altri» e lo scorrimento continuo (`TablePagination`, prop `loadMore`).
         */
        loadMore: accumulate
            ? {
                  hasMore: rows.length < totalItems,
                  isLoading: isLoadingMore,
                  failed: loadMoreFailed,
                  loaded: rows.length,
                  onLoadMore: loadMore,
              }
            : undefined,
    };
};
