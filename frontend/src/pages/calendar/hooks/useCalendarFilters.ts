import { useAuth } from "@/components/use-auth";
import { type CalendarFilters, getStoredCalendarFilters, setStoredCalendarFilters } from "@/lib/calendarFilters";
import { getInterventionRowColor } from "@/lib/interventions";
import { preferencesHydratedEvent } from "@/lib/preferencesSync";
import type { StatusKey } from "@/lib/statusColors";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { InterventionCalendarEvent } from "./useCalendarInterventions";

/**
 * I filtri del calendario e gli eventi che lasciano passare. Li usano il calendario del desktop e la pagina «Oggi»
 * del telefono: la scelta salvata è una sola, quindi vale su entrambi.
 */
export const useCalendarFilters = (events: InterventionCalendarEvent[]) => {
    const { user } = useAuth();
    const collaboratorId = user?.collaboratorId ?? null;
    const [filters, setFilters] = useState<CalendarFilters>(() => getStoredCalendarFilters());

    // Le preferenze del server arrivano dopo l'accesso, a calendario già montato: i filtri si rileggono.
    useEffect(() => {
        const onHydrated = () => setFilters(getStoredCalendarFilters());

        window.addEventListener(preferencesHydratedEvent, onHydrated);
        return () => window.removeEventListener(preferencesHydratedEvent, onHydrated);
    }, []);

    const updateFilters = useCallback((next: CalendarFilters) => {
        setFilters(next);
        setStoredCalendarFilters(next);
    }, []);

    // «Solo i miei» senza un collaboratore collegato non può filtrare: una scelta salvata da un altro
    // account non deve svuotare il calendario senza modo di spegnerla (la casella è disabilitata).
    const isMineActive = filters.mine && collaboratorId !== null;

    // Il filtro lavora sugli eventi già caricati (il calendario li chiede per intervallo visibile) e
    // ne lascia intatto l'ordine.
    const visibleEvents = useMemo(
        () =>
            events.filter(
                (event) =>
                    !filters.hidden.includes(getInterventionRowColor(event.resource)) &&
                    (filters.type === "all" || event.resource.type === filters.type) &&
                    (!isMineActive || event.resource.collaboratorId === collaboratorId)
            ),
        [events, filters.hidden, filters.type, isMineActive, collaboratorId]
    );

    const toggleHidden = (key: StatusKey) =>
        updateFilters({
            ...filters,
            hidden: filters.hidden.includes(key)
                ? filters.hidden.filter((hiddenKey) => hiddenKey !== key)
                : [...filters.hidden, key],
        });

    return {
        filters,
        updateFilters,
        toggleHidden,
        resetFilters: () => updateFilters({ hidden: [], type: "all", mine: false }),
        /** Se l'account è collegato a un collaboratore: senza, «Solo i miei» è disabilitato. */
        canFilterMine: collaboratorId !== null,
        isMineActive,
        activeCount: (filters.hidden.length > 0 ? 1 : 0) + (filters.type !== "all" ? 1 : 0) + (isMineActive ? 1 : 0),
        visibleEvents,
    };
};

export type CalendarFiltersState = ReturnType<typeof useCalendarFilters>;
