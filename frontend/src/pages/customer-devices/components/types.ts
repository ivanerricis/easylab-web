import type { CustomerDeviceType } from "@/types/dtos";

export type CustomerDeviceSortOption =
    | "name:asc"
    | "name:desc"
    | "customer:asc"
    | "customer:desc"
    | "type:asc"
    | "type:desc"
    | "model:asc"
    | "model:desc"
    | "serialNumber:asc"
    | "serialNumber:desc"
    | "installDate:desc"
    | "installDate:asc"
    | "createdAt:desc"
    | "createdAt:asc";

/** Il filtro per categoria: `all` non filtra. */
export type CustomerDeviceCategoryFilter = "all" | CustomerDeviceType;

export const DEFAULT_CUSTOMER_DEVICE_SORT_OPTION: CustomerDeviceSortOption = "name:asc";

export const customerDeviceSortOptions: { value: CustomerDeviceSortOption; label: string }[] = [
    { value: "name:asc", label: "Nome (A-Z)" },
    { value: "name:desc", label: "Nome (Z-A)" },
    { value: "customer:asc", label: "Cliente (A-Z)" },
    { value: "customer:desc", label: "Cliente (Z-A)" },
    { value: "type:asc", label: "Categoria (A-Z)" },
    { value: "type:desc", label: "Categoria (Z-A)" },
    { value: "model:asc", label: "Marca e modello (A-Z)" },
    { value: "model:desc", label: "Marca e modello (Z-A)" },
    { value: "serialNumber:asc", label: "Numero di serie (A-Z)" },
    { value: "serialNumber:desc", label: "Numero di serie (Z-A)" },
    { value: "installDate:desc", label: "Installati di recente" },
    { value: "installDate:asc", label: "Installati da più tempo" },
    { value: "createdAt:desc", label: "Più recenti" },
    { value: "createdAt:asc", label: "Meno recenti" },
];
