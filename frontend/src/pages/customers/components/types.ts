export type CustomerSortOption = "createdAt:desc" | "createdAt:asc" | "name:asc" | "name:desc";

/** Il filtro per tipo di cliente: `all` non filtra. */
export type CustomerKindFilter = "all" | "private" | "company";

export const customerKindOptions: { value: Exclude<CustomerKindFilter, "all">; label: string }[] = [
    { value: "private", label: "Privati" },
    { value: "company", label: "Aziende" },
];

export const DEFAULT_CUSTOMER_SORT_OPTION: CustomerSortOption = "name:asc";

export const customerSortOptions: { value: CustomerSortOption; label: string }[] = [
    { value: "createdAt:desc", label: "Più recenti" },
    { value: "createdAt:asc", label: "Meno recenti" },
    { value: "name:asc", label: "Nome (A-Z)" },
    { value: "name:desc", label: "Nome (Z-A)" },
];
