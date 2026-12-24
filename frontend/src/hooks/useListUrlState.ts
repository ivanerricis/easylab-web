import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useSearchParams, type Location } from "react-router-dom";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";

/** I nomi dei parametri comuni a tutte le liste: stanno qui perché li scrive più di una pagina. */
export const listUrlParams = {
    search: "q",
    page: "page",
    sort: "sort",
    dateFrom: "from",
    dateTo: "to",
} as const;

/** Un valore da scrivere nell'indirizzo; `null` (o stringa vuota) toglie il parametro. */
type ParamChanges = Record<string, string | null | undefined>;

/**
 * I parametri appena scritti e non ancora mostrati dal router, per indirizzo di partenza: due liste
 * che scrivono nello stesso giro si sommano invece di sovrascriversi.
 */
const pendingParams = new WeakMap<Location, URLSearchParams>();

const parsePage = (value: string | null) => {
    const page = Number(value);

    return Number.isInteger(page) && page > 1 ? page : 1;
};

/**
 * Legge un parametro che può valere solo alcune cose: tutto il resto (un link vecchio, un
 * valore scritto a mano) ricade sul default invece di arrivare all'API.
 */
export const readEnumParam = <T extends string>(
    searchParams: URLSearchParams,
    key: string,
    allowed: readonly T[],
    fallback: T,
    normalize: (value: string | null) => string | null = (value) => value
): T => {
    const value = normalize(searchParams.get(key));

    return allowed.includes(value as T) ? (value as T) : fallback;
};

/** Una data `AAAA-MM-GG`, oppure niente: stesso formato che usano i filtri per data. */
export const readDateParam = (searchParams: URLSearchParams, key: string) => {
    const value = searchParams.get(key);

    return value != null && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined;
};

/**
 * Lo stato di una lista — filtri, ordinamento, ricerca, pagina — tenuto nell'indirizzo invece
 * che nello stato del componente.
 *
 * Prima stava in `useState`, quindi viveva quanto la pagina: aprire un report e tornare
 * indietro rimontava la lista da zero, e chi aveva cercato "Rossi" ed era a pagina 3 si
 * ritrovava a pagina 1 senza ricerca. Nell'indirizzo lo stato sopravvive al "Indietro" del
 * browser, a un ricaricamento, e si può mandare a un collega come link.
 *
 * Le scritture usano `replace`: cambiare filtro non aggiunge una voce alla cronologia,
 * altrimenti "Indietro" ripercorrerebbe ogni tasto premuto nella ricerca invece di tornare
 * alla pagina precedente.
 *
 * Ogni modifica che non riguarda la pagina la riporta alla prima, nella stessa scrittura: è la
 * regola che prima applicava `useTablePagination` durante il render, ma l'indirizzo non si
 * può cambiare durante il render.
 *
 * Una pagina con più liste (la scheda del cliente) dà a ciascuna il suo `pageKey` e i suoi nomi
 * dei filtri: ogni lista riporta alla prima solo la propria pagina. Il `setSearchParams` di React
 * Router non accoda gli aggiornamenti come `setState` e riparte dall'indirizzo del render in cui è
 * stato creato, percorso compreso: qui si scrive sempre a partire dall'ultimo (vedi
 * `pendingParams`), così una lista non annulla la scrittura di un'altra né il cambio di tab.
 */
export const useListUrlState = ({ pageKey = listUrlParams.page }: { pageKey?: string } = {}) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const location = useLocation();
    // Letti da una ref: anche una funzione presa in un render precedente (il blocco di righe che
    // arriva tardi) scrive sull'indirizzo di adesso.
    const latestRef = useRef({ location, setSearchParams });
    useLayoutEffect(() => {
        latestRef.current = { location, setSearchParams };
    });

    const updateParams = useCallback(
        (changes: ParamChanges) => {
            const { location, setSearchParams } = latestRef.current;
            const next = new URLSearchParams(pendingParams.get(location) ?? location.search);

            for (const [key, value] of Object.entries(changes)) {
                if (value == null || value === "") {
                    next.delete(key);
                } else {
                    next.set(key, value);
                }
            }

            if (!(pageKey in changes)) {
                next.delete(pageKey);
            }

            pendingParams.set(location, next);
            setSearchParams(next, { replace: true });
        },
        [pageKey]
    );

    const setCurrentPage = useCallback(
        (page: number) => updateParams({ [pageKey]: page > 1 ? String(page) : null }),
        [updateParams, pageKey]
    );

    return {
        searchParams,
        updateParams,
        currentPage: parsePage(searchParams.get(pageKey)),
        setCurrentPage,
        /** Per chi cambia qualcosa che non sta nell'indirizzo (le righe per pagina). */
        resetPage: useCallback(() => updateParams({}), [updateParams]),
    };
};

/**
 * Il testo di ricerca di una lista: quello che si sta scrivendo resta nel componente, e
 * nell'indirizzo arriva solo dopo la pausa di battitura.
 *
 * Il campo non può leggere direttamente dall'indirizzo: la navigazione è asincrona, e un
 * campo controllato che si aggiorna in ritardo perde lettere e sposta il cursore. Per lo
 * stesso motivo il valore "ufficiale" — quello da mandare all'API — è `committed`, che è già
 * rallentato: gli hook delle righe non fanno un secondo debounce.
 *
 * Se l'indirizzo cambia da fuori (un link, "Indietro", la ricerca globale che porta qui con
 * `?q=`), il campo si riallinea.
 */
export const useUrlSearchText = (committed: string, commit: (value: string) => void) => {
    const [draft, setDraft] = useState(committed);
    const debouncedDraft = useDebouncedValue(draft);
    const [previousCommitted, setPreviousCommitted] = useState(committed);

    if (committed !== previousCommitted) {
        setPreviousCommitted(committed);

        // Se coincide con il testo appena rallentato, il cambio l'abbiamo scritto noi.
        if (committed !== debouncedDraft) {
            setDraft(committed);
        }
    }

    // Un evento e non una dipendenza: l'effetto deve partire quando cambia il testo scritto,
    // non quando cambia l'indirizzo. Con `committed` fra le dipendenze, un cambio da fuori
    // arriverebbe mentre il testo rallentato è ancora quello vecchio, e lo riscriverebbe.
    const commitIfChanged = useEffectEvent((value: string) => {
        if (value !== committed) {
            commit(value);
        }
    });

    useEffect(() => {
        commitIfChanged(debouncedDraft);
    }, [debouncedDraft]);

    return [draft, setDraft] as const;
};
