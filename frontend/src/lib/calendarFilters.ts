import { formatInterventionType } from "@/lib/interventions";
import { safeStorage } from "@/lib/safeStorage";
import { interventionLegend } from "@/lib/statusLegends";
import type { StatusKey } from "@/lib/statusColors";
import type { InterventionType } from "@/types/dtos";

/**
 * I filtri del calendario degli interventi: quali stati (colori della legenda) nascondere, che tipo
 * mostrare, se vedere solo gli interventi del proprio collaboratore. Stanno in una sola chiave di
 * localStorage, sincronizzata sul server come la vista (vedi `preferenceKeys.ts`), così ognuno
 * ritrova il calendario com'era sul prossimo dispositivo.
 */
export type CalendarTypeFilter = "all" | InterventionType;

export type CalendarFilters = {
    hidden: StatusKey[];
    type: CalendarTypeFilter;
    mine: boolean;
};

export const calendarFiltersStorageKey = "easylab-web-calendar-filters";

export const emptyCalendarFilters: CalendarFilters = { hidden: [], type: "all", mine: false };

const calendarTypes: InterventionType[] = ["lab", "customer_site", "remote", "material_delivery"];

export const calendarTypeFilters: CalendarTypeFilter[] = ["all", ...calendarTypes];

/** Le voci del menu «Tipo», senza «Tutti i tipi». */
export const calendarTypeOptions = calendarTypes.map((type) => ({ value: type, label: formatInterventionType(type) }));

const legendKeys = interventionLegend.map((item) => item.key);

/**
 * Legge il valore salvato scartando tutto ciò che non conosce: un JSON rotto, una chiave di stato o un
 * tipo che non esistono più (o scritti a mano) non devono nascondere interventi senza che l'utente
 * sappia perché. Nel dubbio il calendario mostra tutto.
 */
export const parseCalendarFilters = (raw: string | null): CalendarFilters => {
    if (!raw) {
        return emptyCalendarFilters;
    }

    let parsed: unknown;

    try {
        parsed = JSON.parse(raw);
    } catch {
        return emptyCalendarFilters;
    }

    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        return emptyCalendarFilters;
    }

    const { hidden, type, mine } = parsed as Record<string, unknown>;

    return {
        hidden: Array.isArray(hidden) ? legendKeys.filter((key) => hidden.includes(key)) : emptyCalendarFilters.hidden,
        type: calendarTypeFilters.includes(type as CalendarTypeFilter) ? (type as CalendarTypeFilter) : "all",
        mine: mine === true,
    };
};

export const getStoredCalendarFilters = (): CalendarFilters =>
    parseCalendarFilters(safeStorage.get(calendarFiltersStorageKey));

/** Con tutto di serie la chiave si toglie, invece di lasciare un valore che non dice niente. */
export const setStoredCalendarFilters = (filters: CalendarFilters) => {
    if (filters.hidden.length === 0 && filters.type === "all" && !filters.mine) {
        safeStorage.remove(calendarFiltersStorageKey);
        return;
    }

    const value: { hidden?: StatusKey[]; type?: CalendarTypeFilter; mine?: boolean } = {};

    if (filters.hidden.length > 0) {
        value.hidden = filters.hidden;
    }

    if (filters.type !== "all") {
        value.type = filters.type;
    }

    if (filters.mine) {
        value.mine = true;
    }

    safeStorage.set(calendarFiltersStorageKey, JSON.stringify(value));
};
