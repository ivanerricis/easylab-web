import { useCallback, useEffect, useRef } from "react";

export type LatestRequest = {
    /** Da passare alla funzione di API (e quindi ad axios): annulla davvero la richiesta superata. */
    signal: AbortSignal;
    /**
     * Vero finché questa è la richiesta più recente e non è stata annullata. Va controllato
     * dopo ogni `await`, sia sulla risposta sia nel `catch` e nel `finally`.
     */
    isCurrent: () => boolean;
};

/**
 * Vale solo la richiesta più recente, e quella superata viene annullata.
 *
 * Due difetti, e la stessa cura in ogni lista. Una risposta lenta, arrivata dopo una più
 * nuova, sovrascriveva la tabella con dati non più validi: si vedeva digitando in fretta nella
 * ricerca, o sfogliando i mesi. E il server completava comunque le richieste di cui nessuno
 * avrebbe letto il risultato: digitando "mario" partivano cinque ricerche. Con l'abort la
 * connessione si chiude e Postgres interrompe la query in corso.
 *
 * Allo smontaggio si annulla anche la richiesta in volo. `isCurrent` diventa falso anche
 * quando la richiesta è annullata, e non solo quando è superata: la richiesta annullata allo
 * smontaggio è ancora la più recente, e senza questo controllo l'annullamento passerebbe per
 * un errore di rete, con un avviso rosso per chi ha solo cambiato pagina.
 *
 * Prima ogni hook (liste, calendario, dashboard) aveva la propria copia dell'id e del
 * controller.
 */
export const useLatestRequest = () => {
    const latestIdRef = useRef(0);
    const inFlightRef = useRef<AbortController | null>(null);

    useEffect(
        () => () => {
            inFlightRef.current?.abort();
        },
        []
    );

    return useCallback((): LatestRequest => {
        const id = latestIdRef.current + 1;
        latestIdRef.current = id;

        inFlightRef.current?.abort();
        const controller = new AbortController();
        inFlightRef.current = controller;

        return {
            signal: controller.signal,
            isCurrent: () => !controller.signal.aborted && id === latestIdRef.current,
        };
    }, []);
};
