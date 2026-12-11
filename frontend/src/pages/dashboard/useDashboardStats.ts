import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage, getInterventionStats } from "@/lib/api";
import type { InterventionStatsDto } from "@/lib/api/interventions";
import { getMonthKey, shiftMonthKey } from "@/lib/monthKey";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { getRevenueComparison } from "./revenueComparison";

/**
 * Lo stato dei numeri della dashboard in un oggetto solo. Erano sei `useState` separati sparsi
 * nella pagina, fra calendario e dialoghi: qui stanno insieme, con i caricamenti che li scrivono.
 */
type DashboardStatsState = {
    /** Il mese degli incassi, "AAAA-MM". */
    selectedMonth: string;
    // `null` finché non arriva una risposta: su errore la scheda mostra "—" e non un falso
    // "0,00 €" (o "0 interventi aperti"), indistinguibile da un mese davvero vuoto.
    stats: InterventionStatsDto | null;
    /** Il mese a cui si riferiscono `stats`: resta quello vecchio finché non arriva la risposta del nuovo. */
    loadedMonth: string | null;
    isStatsLoading: boolean;
    /**
     * Come nelle liste: il velo che copre tutto ha senso solo quando non c'è ancora niente da
     * vedere. Dal secondo caricamento in poi (cambio mese, pulsante Aggiorna) i numeri precedenti
     * restano leggibili e attenuati, così cliccare due volte la freccia del mese non finisce
     * contro un velo che intercetta il clic.
     */
    hasLoadedOnce: boolean;
    /**
     * L'ultimo caricamento è fallito: oltre al toast (che sparisce) la pagina mostra una riga fissa
     * con "Riprova". Si azzera a ogni nuovo tentativo e al successo.
     */
    hasLoadError: boolean;
};

/**
 * I contatori e gli incassi della dashboard: stato, caricamenti e mese scelto.
 *
 * Stavano dentro `DashboardPage`, che fra questo, il calendario, i dialoghi e il grafico era
 * arrivata a oltre settecento righe. Il comportamento è lo stesso di prima, e i test della
 * pagina (`DashboardPage.test.tsx`) lo provano da fuori.
 */
export const useDashboardStats = () => {
    const [state, setState] = useState<DashboardStatsState>(() => ({
        selectedMonth: getMonthKey(new Date()),
        stats: null,
        loadedMonth: null,
        isStatsLoading: true,
        hasLoadedOnce: false,
        hasLoadError: false,
    }));
    const { selectedMonth, stats } = state;
    // Il mese scelto anche in un ref, per chi lo legge dopo un `await`: la creazione di un intervento
    // ricaricava gli incassi del mese catturato all'apertura del dialogo, anche se nel frattempo
    // se n'era scelto un altro.
    const selectedMonthRef = useRef(state.selectedMonth);
    // L'ultimo mese i cui dati sono arrivati davvero: se il caricamento di un altro fallisce,
    // l'etichetta torna qui, sui numeri che sono ancora a schermo.
    const loadedMonthRef = useRef<string | null>(null);
    // Vale solo la risposta più recente (`useLatestRequest`): sfogliando i mesi in fretta partiva
    // una richiesta per mese, e quella di un mese già superato poteva arrivare per ultima e
    // scrivere i suoi incassi sotto l'etichetta dell'altro. All'uscita dalla dashboard la
    // richiesta in volo viene annullata, senza avviso d'errore.
    const startStatsRequest = useLatestRequest();

    /**
     * I contatori e gli incassi di un mese, in una richiesta sola (`GET /interventions/stats?month=`). Il mese si
     * chiede qui, non con un effetto sul mese scelto: così su errore l'etichetta può tornare all'ultimo mese
     * caricato senza che quel ritorno faccia partire un'altra richiesta, destinata a fallire di nuovo.
     *
     * La richiesta superata viene anche annullata, come nel calendario: il controllo sull'id
     * basterebbe a scartarne la risposta, ma così il server non calcola un mese che nessuno
     * guarderà più.
     */
    const loadStats = useCallback(
        async (month: string) => {
            const request = startStatsRequest();
            setState((previous) => ({ ...previous, isStatsLoading: true, hasLoadError: false }));

            try {
                const nextStats = await getInterventionStats(month, request.signal);

                if (!request.isCurrent()) {
                    return;
                }

                loadedMonthRef.current = month;
                setState((previous) => ({ ...previous, stats: nextStats, loadedMonth: month }));
            } catch (error) {
                if (!request.isCurrent()) {
                    return;
                }

                toast.error(getApiErrorMessage(error, "Impossibile caricare i dati dashboard"));
                setState((previous) => ({ ...previous, hasLoadError: true }));

                // L'etichetta torna al mese dei numeri a schermo. Senza un mese caricato resta
                // quella scelta, e i numeri sono "—".
                const loadedMonth = loadedMonthRef.current;
                if (loadedMonth) {
                    selectedMonthRef.current = loadedMonth;
                    setState((previous) => ({ ...previous, selectedMonth: loadedMonth }));
                }
            } finally {
                // «Caricato almeno una volta» solo per la richiesta che conta: in sviluppo React monta
                // la pagina due volte, la prima richiesta viene annullata e finiva subito, e le schede
                // passavano dallo scheletro a «—» mentre la seconda era ancora in volo.
                if (request.isCurrent()) {
                    setState((previous) => ({ ...previous, isStatsLoading: false, hasLoadedOnce: true }));
                }
            }
        },
        [startStatsRequest]
    );

    /**
     * Ricarica i numeri del mese scelto *adesso*, letto dal ref: dopo la creazione di un intervento
     * (che arriva dopo un `await`) o con "Aggiorna". Stabile, così la si può passare a
     * `useCreateInterventionFlow` senza ricreare il gestore a ogni ridisegno.
     */
    const reloadStats = useCallback(() => loadStats(selectedMonthRef.current), [loadStats]);

    // Solo al montaggio: il cambio di mese chiede i suoi dati da sé (`selectMonth`).
    useEffect(() => {
        startTransition(() => {
            void loadStats(selectedMonthRef.current);
        });
    }, [loadStats]);

    const selectMonth = (month: string) => {
        selectedMonthRef.current = month;
        setState((previous) => ({ ...previous, selectedMonth: month }));
        void loadStats(month);
    };

    const isCurrentMonth = selectedMonth === getMonthKey(new Date());

    // Dal ref e non dallo stato: due clic nello stesso istante partono entrambi dal mese giusto.
    const selectPreviousMonth = () => selectMonth(shiftMonthKey(selectedMonthRef.current, -1));
    const selectNextMonth = () => {
        if (selectedMonthRef.current === getMonthKey(new Date())) {
            return;
        }
        selectMonth(shiftMonthKey(selectedMonthRef.current, 1));
    };

    const monthlyRevenue = stats?.monthlyRevenue ?? null;
    const monthlyRevenueSeries = useMemo(() => stats?.series ?? [], [stats]);
    const previousMonthToDate = stats?.previousMonthToDate ?? null;

    // Etichetta e confronto seguono i numeri a schermo e non il clic: scritti per il mese nuovo
    // sopra la cifra del vecchio, cambiavano due volte (subito, poi all'arrivo dei dati) e
    // dicevano per un istante un confronto sbagliato. La freccia e la barra scelta, invece,
    // rispondono subito.
    const displayedMonth = state.loadedMonth ?? selectedMonth;
    const isDisplayedMonthCurrent = displayedMonth === getMonthKey(new Date());

    const revenueComparison = useMemo(
        () =>
            getRevenueComparison({
                selectedMonth: displayedMonth,
                isCurrentMonth: isDisplayedMonthCurrent,
                monthlyRevenue,
                series: monthlyRevenueSeries,
                previousMonthToDate,
            }),
        [displayedMonth, isDisplayedMonthCurrent, monthlyRevenue, monthlyRevenueSeries, previousMonthToDate]
    );

    return {
        selectedMonth,
        displayedMonth,
        isCurrentMonth,
        selectMonth,
        selectPreviousMonth,
        selectNextMonth,
        stats,
        monthlyRevenue,
        monthlyRevenueSeries,
        revenueComparison,
        isLoading: state.isStatsLoading,
        hasLoadedOnce: state.hasLoadedOnce,
        hasLoadError: state.hasLoadError,
        reloadStats,
    };
};
