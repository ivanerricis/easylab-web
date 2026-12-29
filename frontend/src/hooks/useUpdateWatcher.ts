import { useEffect, useRef, useState } from "react";
import { useBusyGuard } from "@/components/use-busy-guard";
import { getUpdateState } from "@/lib/api";
import { updateBusyState, updatePhaseSteps } from "@/lib/updatePhases";

const POLL_INTERVAL_MS = 5000;

/**
 * L'aggiornamento parte da un browser solo ma ricostruisce i container per tutti: senza
 * questa sorveglianza le altre postazioni continuavano a lavorare mentre il backend stava
 * per sparire — scrivendo mentre girano le migrazioni — e a fine aggiornamento restavano con
 * il bundle vecchio in pagina. Ogni scheda autenticata interroga quindi lo stato per conto
 * suo, mostra lo stesso blocco a schermo e ricarica quando l'aggiornamento è riuscito.
 */
export const useUpdateWatcher = () => {
    const { setBusy } = useBusyGuard();
    const wasUpdatingRef = useRef(false);
    // Per il banner "aggiornamento programmato": arriva con lo stesso giro di polling.
    const [scheduledAt, setScheduledAt] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        let isPolling = false;

        const poll = async () => {
            // Con una connessione che non risponde le domande si accumulavano una sull'altra, e su
            // HTTP/1 occupavano da sole tutte le connessioni che il browser concede al sito.
            if (isPolling) {
                return;
            }

            isPolling = true;

            let state;
            let phase;
            let build;
            let nextScheduledAt;

            try {
                ({ state, phase, build, scheduledAt: nextScheduledAt } = await getUpdateState());
            } catch {
                // Mentre i container si ricostruiscono il backend non risponde: un errore di
                // rete non è la fine dell'aggiornamento, quindi il blocco resta dov'è.
                return;
            } finally {
                isPolling = false;
            }

            if (cancelled) {
                return;
            }

            setScheduledAt(nextScheduledAt ?? null);

            if (state === "running") {
                wasUpdatingRef.current = true;
                // Riasserito a ogni giro di proposito: se qualcun altro toglie il blocco
                // (il pannello Impostazioni lo fa quando rinuncia ad aspettare) torna su.
                // Le fasi arrivano dallo stato del server, così anche le schede che non hanno
                // lanciato l'aggiornamento mostrano a che punto è. Se il server non ne
                // dichiara una (ancora o già) si tiene quella che c'è: sulla scheda che ha
                // lanciato l'aggiornamento è il pannello a tenerla, e a fine corsa a metterla
                // "oltre l'ultima".
                setBusy((prev) =>
                    updateBusyState({
                        activeStepKey: phase ?? prev?.activeStepKey ?? updatePhaseSteps[0].key,
                        build,
                        // Lo stato pubblico non dice le versioni: la riga la mette il pannello
                        // della scheda che ha lanciato l'aggiornamento, qui si tiene.
                        subtitle: prev?.subtitle,
                    })
                );
                return;
            }

            if (!wasUpdatingRef.current) {
                return;
            }

            wasUpdatingRef.current = false;
            // Nella scheda che ha lanciato l'aggiornamento il pannello mostra l'esito (errore da
            // leggere, o conto alla rovescia): quello resta, lo chiude chi l'ha aperto.
            // `setBusy` risolve la funzione subito, quindi `showsOutcome` è già deciso qui sotto.
            let showsOutcome = false;
            setBusy((prev) => {
                showsOutcome = Boolean(prev?.outcome);
                return showsOutcome ? prev : null;
            });

            // Se l'aggiornamento è fallito non c'è niente di nuovo da caricare e ricaricare
            // qui butterebbe via l'errore mostrato a chi l'ha lanciato. Con un esito a schermo
            // ricarica il pannello, a fine conto alla rovescia.
            if (state === "success" && !showsOutcome) {
                window.location.reload();
            }
        };

        void poll();
        const intervalId = window.setInterval(() => void poll(), POLL_INTERVAL_MS);

        return () => {
            cancelled = true;
            window.clearInterval(intervalId);
        };
    }, [setBusy]);

    return { scheduledAt };
};
