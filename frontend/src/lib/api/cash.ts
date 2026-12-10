import type { CashMovementDto, CashMovementKind, CashSummaryDto } from "@/types/dtos";
import { api, createEntityApi } from "./client";
import type { EntityListParams } from "./client";

/** I movimenti che si registrano a mano: gli altri nascono dagli interventi. */
export type ManualCashKind = "deposit" | "withdrawal";

export type CashPeriodParams = {
    /** `AAAA-MM-GG`. */
    dateFrom?: string;
    dateTo?: string;
};

export type ListCashParams = EntityListParams &
    CashPeriodParams & {
        kind?: CashMovementKind;
        sortOrder?: "asc" | "desc";
    };

type CashCreateInput = {
    kind: ManualCashKind;
    amount: number;
    reason: string;
    /** ISO; senza, il server usa l'istante della richiesta. */
    occurredAt?: string;
};

type CashUpdateInput = Partial<CashCreateInput>;

// Le chiamate CRUD vengono da `createEntityApi` (vedi `client.ts`).
const cashApi = createEntityApi<CashMovementDto, CashCreateInput, CashUpdateInput, ListCashParams>("/cash", {
    extraListParams: ({ kind, dateFrom, dateTo, sortOrder }) => ({ kind, dateFrom, dateTo, sortOrder }),
});

export const listCashMovements = cashApi.list;
export const createCashMovement = cashApi.create;
export const updateCashMovement = cashApi.update;
export const deleteCashMovement = cashApi.remove;

export const getCashSummary = async (params: CashPeriodParams, signal?: AbortSignal) =>
    (await api.get<CashSummaryDto>("/cash/summary", { params, signal })).data;

/** Quali degli interventi citati con `#numero` non esistono: serve al dialogo per bloccare il salvataggio. */
export const getMissingCashInterventionRefs = async (ids: number[], signal?: AbortSignal) =>
    (await api.get<{ missing: number[] }>("/cash/intervention-refs", { params: { ids: ids.join(",") }, signal })).data
        .missing;

/** Il resoconto PDF del periodo, da aprire con `openPrintWindow`. */
export const getCashPrintUrl = (params?: CashPeriodParams) =>
    api.getUri({ url: "/cash/print", params: { dateFrom: params?.dateFrom, dateTo: params?.dateTo } });
