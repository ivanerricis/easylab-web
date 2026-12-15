import type { CustomerDeviceType } from "@/types/dtos";

export type CustomerDeviceSortOption =
    | "name:asc"
    | "name:desc"
    | "customer:asc"
    | "customer:desc"
    | "type:asc"
    | "type:desc"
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
    { value: "createdAt:desc", label: "Più recenti" },
    { value: "createdAt:asc", label: "Meno recenti" },
];
