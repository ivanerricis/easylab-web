import type { PurchaseItemDto } from "@/types/dtos";
import { api, createEntityApi } from "./client";
import type { EntityListParams } from "./client";

export type PurchaseView = "active" | "history";

export type PurchaseSortBy = "material" | "quantity" | "customer" | "createdAt" | "removedAt";

export type PurchaseCreateInput = {
    material: string;
    quantity?: number;
    note?: string | null;
    customerId?: number | null;
};

export type PurchaseUpdateInput = Partial<PurchaseCreateInput>;

export type ListPurchasesParams = EntityListParams & {
    /** Di serie la lista; `history` mostra le voci tolte. */
    view?: PurchaseView;
    sortBy?: PurchaseSortBy;
    sortOrder?: "asc" | "desc";
};

// Le chiamate CRUD vengono da `createEntityApi` (vedi `client.ts`).
const purchasesApi = createEntityApi<PurchaseItemDto, PurchaseCreateInput, PurchaseUpdateInput, ListPurchasesParams>(
    "/purchases",
    { extraListParams: ({ view, sortBy, sortOrder }) => ({ view, sortBy, sortOrder }) }
);

export const listPurchases = purchasesApi.list;
export const createPurchase = purchasesApi.create;
export const updatePurchase = purchasesApi.update;
/** Cancellazione definitiva: il server la accetta solo per le voci dello storico. */
export const deletePurchase = purchasesApi.remove;

/** Toglie dalla lista (reversibile): restituisce gli id davvero tolti, che «Annulla» rimette. */
export const removePurchases = async (ids: number[]) =>
    (await api.post<{ ids: number[] }>("/purchases/remove", { ids })).data.ids;

export const restorePurchases = async (ids: number[]) =>
    (await api.post<{ ids: number[] }>("/purchases/restore", { ids })).data.ids;
