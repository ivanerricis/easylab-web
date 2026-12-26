import { getApiErrorMessage, listInterventions } from "@/lib/api";
import { formatInterventionType } from "@/lib/interventions";
import type { InterventionDto } from "@/types/dtos";
import { useLatestRequest } from "@/hooks/useLatestRequest";
import { startTransition, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

export type InterventionCalendarEvent = {
    id: number;
    title: string;
    start: Date;
    end: Date;
    allDay?: boolean;
    resource: InterventionDto;
};

const toEventDate = (interventionDate: string, time: string) => new Date(`${interventionDate}T${time}`);

const toCalendarEvent = (intervention: InterventionDto): InterventionCalendarEvent => {
    const title = `${intervention.customer} · ${formatInterventionType(intervention.type)}`;

    if (intervention.startTime && intervention.endTime) {
        return {
            id: intervention.id,
            title,
            start: toEventDate(intervention.interventionDate, intervention.startTime),
            end: toEventDate(intervention.interventionDate, intervention.endTime),
            resource: intervention,
        };
    }

    // Le consegne materiale hanno solo una data (senza orario): evento a giornata intera.
    const day = new Date(`${intervention.interventionDate}T00:00:00`);

    return {
        id: intervention.id,
        title,
        start: day,
        end: day,
        allDay: true,
        resource: intervention,
    };
};

export type CalendarRange = { from: string; to: string };

/**
 * Interventi da mostrare nel calendario, limitati all'intervallo che il calendario sta
 * visualizzando.
 *
 * Prima l'elenco veniva chiesto per intero, e `takeUnpaginated` lo tagliava a 5000 righe: con
 * più interventi di così quelli in eccesso sparivano dal calendario senza alcun errore, solo
 * un avviso nei log del server. Chiedere il periodo visibile risolve il troncamento ed è
 * anche molto più leggero — il browser riceve qualche decina di KB invece di quasi due MB.
 *
 * `range` arriva dal calendario stesso (`onRangeChange`), che è l'unico a sapere quali giorni
 * sta disegnando: la vista mensile, per esempio, mostra anche la coda del mese precedente e
 * l'inizio del successivo. Finché è `null` non si carica nulla: il primo intervallo arriva
 * al montaggio del componente, quindi si evita una richiesta iniziale sull'intervallo
 * sbagliato.
 */
export const useCalendarInterventions = (range: CalendarRange | null) => {
    const [events, setEvents] = useState<InterventionCalendarEvent[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);

    // Un reload dopo una modifica può risolversi prima di quello che ha superato, e sfogliando
    // i mesi in fretta ne partiva una per mese attraversato: vedi `useLatestRequest`.
    const startRequest = useLatestRequest();

    const loadEvents = useCallback(async () => {
        if (!range) {
            return;
        }

        const request = startRequest();

        setIsLoading(true);

        try {
            const interventions = await listInterventions({
                scheduledFrom: range.from,
                scheduledTo: range.to,
                pageSize: 1000,
                signal: request.signal,
            });

            if (!request.isCurrent()) {
                return;
            }

            // Il periodo visibile sta comodamente sotto il tetto di righe, ma se un giorno
            // non ci stesse è meglio dirlo: un calendario che tace e mostra solo una parte
            // degli interventi è esattamente il difetto che questa modifica ha corretto.
            if (interventions.totalItems > interventions.items.length) {
                toast.warning(
                    `Nel periodo mostrato ci sono ${interventions.totalItems} interventi: ne vengono disegnati ` +
                        `${interventions.items.length}. Passa alla vista settimana o giorno per vederli tutti.`
                );
            }

            setEvents(interventions.items.map(toCalendarEvent));
            setLoadError(null);
        } catch (error) {
            if (!request.isCurrent()) {
                return;
            }

            const message = "Impossibile caricare gli interventi";
            setLoadError(message);
            toast.error(getApiErrorMessage(error, message));
        } finally {
            if (request.isCurrent()) {
                setIsLoading(false);
                setHasLoadedOnce(true);
            }
        }
    }, [range, startRequest]);

    useEffect(() => {
        startTransition(() => {
            void loadEvents();
        });
    }, [loadEvents]);

    return {
        events,
        isLoading,
        /**
         * Primo caricamento: solo qui ha senso il velo che copre il calendario, perché sotto non
         * c'è ancora niente. Dopo, cambiare mese ricarica gli interventi e il velo coprirebbe
         * anche le frecce con cui si cambia mese.
         */
        isInitialLoading: isLoading && !hasLoadedOnce,
        loadEvents,
        /** L'ultimo caricamento è fallito: un giorno senza righe allora non è un giorno vuoto (telefono). */
        loadError,
    };
};
