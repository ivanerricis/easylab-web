import { allInterventionStates, type InterventionState } from "@/lib/interventionStates";
import type { InterventionType } from "@/types/dtos";

// Derivati dai tipi invece di ripeterne i valori: uno stato o un tipo nuovo entra nei
// filtri da sé, e uno rinominato fa fallire la compilazione qui invece di restare un filtro morto.
// "completed" non è fra le voci del menu: è il collegamento della card "Completati" della dashboard
// (tutti i chiusi, qualunque chiusura), che il server capisce ancora.
export type InterventionStatusFilter = "all" | InterventionState | "completed";

export type InterventionTypeFilter = "all" | InterventionType;

/** I valori ammessi dei due filtri: li leggono la pagina (dall'indirizzo) e i filtri predefiniti (da localStorage). */
export const interventionStatusFilters: InterventionStatusFilter[] = ["all", ...allInterventionStates, "completed"];
export const interventionTypeFilters: InterventionTypeFilter[] = [
    "all",
    "material_delivery",
    "customer_site",
    "remote",
    "lab",
];

export type InterventionSortOption =
    | "createdAt:desc"
    | "createdAt:asc"
    | "interventionDate:asc"
    | "interventionDate:desc"
    | "customer:asc"
    | "customer:desc"
    | "status:desc"
    | "status:asc";

export const DEFAULT_INTERVENTION_SORT_OPTION: InterventionSortOption = "createdAt:desc";

export const interventionSortOptions: { value: InterventionSortOption; label: string }[] = [
    { value: "createdAt:desc", label: "Più recenti" },
    { value: "createdAt:asc", label: "Meno recenti" },
    { value: "interventionDate:asc", label: "Data intervento crescente" },
    { value: "interventionDate:desc", label: "Data intervento decrescente" },
    { value: "customer:asc", label: "Cliente (A-Z)" },
    { value: "customer:desc", label: "Cliente (Z-A)" },
    { value: "status:desc", label: "Stato (prima gli aperti)" },
    { value: "status:asc", label: "Stato (prima i chiusi)" },
];
