import {
    interventionSortOptions,
    interventionStatusFilters,
    interventionTypeFilters,
    type InterventionSortOption,
    type InterventionStatusFilter,
    type InterventionTypeFilter,
} from "@/pages/interventions/components/types";
import { listDefaultsKeyPrefix, parseDefaultsRecord, useListDefaults } from "@/hooks/useListDefaults";

/**
 * I filtri con cui si apre l'elenco Interventi, scelti dall'utente in Impostazioni → Elenchi.
 * Ogni campo è facoltativo: assente vuol dire «come di serie» (aperti per il laboratorio, tutti per
 * il resto). Stanno in localStorage con le altre preferenze: vedi `useListDefaults`.
 */
export type InterventionListDefaults = {
    status?: InterventionStatusFilter;
    type?: InterventionTypeFilter;
    sort?: InterventionSortOption;
    mine?: boolean;
};

export const interventionListDefaultsKey = `${listDefaultsKeyPrefix}interventions`;

const sortValues: string[] = interventionSortOptions.map((option) => option.value);

/**
 * Legge il valore salvato scartando ciò che non si riconosce: un campo non valido (un valore
 * rimosso in una versione futura, un JSON scritto a mano) lascia il campo «come di serie» invece di
 * mandare all'API un filtro che non esiste. Un JSON rotto vale «nessun predefinito».
 */
export const parseInterventionListDefaults = (raw: string | null): InterventionListDefaults => {
    const record = parseDefaultsRecord(raw);
    const defaults: InterventionListDefaults = {};

    if (record === null) {
        return defaults;
    }

    if (typeof record.status === "string" && (interventionStatusFilters as string[]).includes(record.status)) {
        defaults.status = record.status as InterventionStatusFilter;
    }

    if (typeof record.type === "string" && (interventionTypeFilters as string[]).includes(record.type)) {
        defaults.type = record.type as InterventionTypeFilter;
    }

    if (typeof record.sort === "string" && sortValues.includes(record.sort)) {
        defaults.sort = record.sort as InterventionSortOption;
    }

    if (record.mine === true) {
        defaults.mine = true;
    }

    return defaults;
};

export const useInterventionListDefaults = () =>
    useListDefaults(interventionListDefaultsKey, parseInterventionListDefaults);
