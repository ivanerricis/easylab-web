import {
    contractSortOptions,
    contractStatusFilters,
    contractTypeFilters,
    type ContractSortOption,
    type ContractStatusFilter,
    type ContractTypeFilter,
} from "@/pages/contracts/components/types";
import { listDefaultsKeyPrefix, parseDefaultsRecord, useListDefaults } from "@/hooks/useListDefaults";

/** I filtri con cui si apre l'elenco Contratti (Impostazioni → Elenchi); campo assente = di serie. */
export type ContractListDefaults = {
    type?: ContractTypeFilter;
    status?: ContractStatusFilter;
    sort?: ContractSortOption;
};

export const contractListDefaultsKey = `${listDefaultsKeyPrefix}contracts`;

const sortValues: string[] = contractSortOptions.map((option) => option.value);

/** Come `parseInterventionListDefaults`: i campi che non si riconoscono vengono scartati. */
export const parseContractListDefaults = (raw: string | null): ContractListDefaults => {
    const record = parseDefaultsRecord(raw);
    const defaults: ContractListDefaults = {};

    if (record === null) {
        return defaults;
    }

    if (typeof record.type === "string" && (contractTypeFilters as string[]).includes(record.type)) {
        defaults.type = record.type as ContractTypeFilter;
    }

    if (typeof record.status === "string" && (contractStatusFilters as string[]).includes(record.status)) {
        defaults.status = record.status as ContractStatusFilter;
    }

    if (typeof record.sort === "string" && sortValues.includes(record.sort)) {
        defaults.sort = record.sort as ContractSortOption;
    }

    return defaults;
};

export const useContractListDefaults = () => useListDefaults(contractListDefaultsKey, parseContractListDefaults);
