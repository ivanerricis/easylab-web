import { api, signalArgs } from "./client";
import type { PaymentMethod, ReportSettlement } from "@/types/dtos";
import type { PaginatedResponse } from "./client";
import type { ReportDto } from "@/types/dtos";

type RawReportDto = Omit<ReportDto, "price" | "technicianPrice" | "totalPrice"> & {
    price: number | string;
    technicianPrice: number | string;
    totalPrice: number | string;
};

const normalizeReportDto = (report: RawReportDto): ReportDto => ({
    ...report,
    price: Number(report.price),
    technicianPrice: Number(report.technicianPrice),
    totalPrice: Number(report.totalPrice),
});

type ReportEntityDto = {
    id: number;
    note: string | null;
    password: string | null;
    issueDescription: string | null;
    serviceDescription: string | null;
    dataBackup: boolean;
    charger: boolean;
    alerted: boolean;
    pickedUp: boolean;
    settlement: ReportSettlement | null;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    price: number;
    paymentMethod: PaymentMethod;
    deviceId: number;
    issueId: number;
    collaboratorId: number | null;
    customerId: number;
    created_at: string;
    updated_at: string | null;
};

export type ReportCreateInput = {
    deviceId: number;
    issueId: number;
    collaboratorId?: number | null;
    customerId: number;
    note?: string | null;
    password?: string | null;
    issueDescription?: string | null;
    serviceDescription?: string | null;
    dataBackup?: boolean;
    charger?: boolean;
    alerted?: boolean;
    pickedUp?: boolean;
    /** La chiusura: `null` = aperto. Il server toglie pagamento, prezzo e fattura che lo stato non prevede. */
    settlement?: ReportSettlement | null;
    paymentMethod?: PaymentMethod;
    price?: number;
    invoiceNumber?: string | null;
    invoiceDate?: string | null;
    /**
     * Il tecnico esterno viaggia con il report: `null` lo toglie, assente lo lascia com'è. Il
     * server lo scrive nella stessa transazione del report (prima era una risorsa a parte, e
     * ogni pagina riconciliava a mano aggiunta, sostituzione e rimozione).
     */
    technicianId?: number | null;
    technicianPrice?: number;
};

export type ReportSortBy = "createdAt" | "customer";

export type ReportStatusFilter = "all" | "open" | "closed" | ReportSettlement;

export type ListReportsParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    /** `closed` = qualunque chiusura; altrimenti uno stato (`ReportStatusFilter`). */
    status?: ReportStatusFilter;
    /** `to_invoice`: solo i report da fatturare (come il filtro degli interventi). */
    billing?: "to_invoice";
    dateFrom?: string;
    dateTo?: string;
    /** Solo i report di quel collaboratore: lo usa la sua scheda. */
    collaboratorId?: number;
    /** Solo i report di quel cliente: lo usa la sua scheda. */
    customerId?: number;
    /** Solo i report affidati a quel tecnico esterno: lo usa la sua scheda. */
    technicianId?: number;
    sortBy?: ReportSortBy;
    sortOrder?: "asc" | "desc";
    /**
     * Annulla la richiesta quando il chiamante la supera con una più recente o smonta la
     * pagina: senza, il server porta comunque a termine una lista che nessuno leggerà.
     * Lo fornisce `usePaginatedRows`.
     */
    signal?: AbortSignal;
};

export function listReports(): Promise<ReportDto[]>;
export function listReports(params: ListReportsParams): Promise<PaginatedResponse<ReportDto>>;
export async function listReports(params?: ListReportsParams) {
    if (!params) {
        const response = await api.get<RawReportDto[]>("/reports");
        return response.data.map(normalizeReportDto);
    }

    const response = await api.get<PaginatedResponse<RawReportDto>>("/reports", {
        params: {
            page: params.page ?? 1,
            pageSize: params.pageSize ?? 1000,
            search: params.search?.trim() || undefined,
            status: params.status,
            billing: params.billing,
            dateFrom: params.dateFrom,
            dateTo: params.dateTo,
            collaboratorId: params.collaboratorId,
            customerId: params.customerId,
            technicianId: params.technicianId,
            sortBy: params.sortBy,
            sortOrder: params.sortOrder,
        },
        signal: params.signal,
    });

    const items = response.data.items.map(normalizeReportDto);

    return {
        ...response.data,
        items,
    };
}

/**
 * Il report singolo, con il suo tecnico esterno: `technicianId` è null e `technicianPrice` 0
 * se non ce l'ha. Solo `GET /reports/:id` li restituisce, per questo il tipo è a parte.
 */
/**
 * Il report come lo restituisce `GET /reports/:id`: con il tecnico esterno e i nomi di ciò a cui
 * rimanda, così la pagina di dettaglio non scarica i cataloghi interi per mostrarli.
 */
type ReportDetailDto = ReportEntityDto & {
    technicianId: number | null;
    technicianPrice: number;
    technicianName: string | null;
    customerName: string | null;
    customerPhone: string | null;
    deviceName: string;
    issueName: string;
    collaboratorName: string | null;
    /**
     * Prezzo interno più compenso tecnico, calcolato dal server con la stessa espressione di
     * `listReports` (Q2): la scheda non lo ricalcola più da sé.
     */
    totalPrice: number;
};

export const getReport = async (id: number, signal?: AbortSignal) =>
    (await api.get<ReportDetailDto>(`/reports/${id}`, ...signalArgs(signal))).data;

export const createReport = async (payload: ReportCreateInput) =>
    (await api.post<ReportEntityDto>("/reports", payload)).data;

export const updateReport = async (id: number, payload: Partial<ReportCreateInput>) =>
    (await api.put<ReportEntityDto>(`/reports/${id}`, payload)).data;

export const deleteReport = async (id: number) => (await api.delete<ReportEntityDto>(`/reports/${id}`)).data;

export const getReportPrintUrl = (id: number) => api.getUri({ url: `/reports/${id}/print` });

/** Stessi filtri della lista, meno pagina e dimensione pagina: esporta tutto ciò che li passa. */
export type ReportExportParams = Omit<ListReportsParams, "page" | "pageSize" | "signal">;

export const getReportsExportUrl = (params?: ReportExportParams) =>
    api.getUri({
        url: "/reports/export.csv",
        params: {
            search: params?.search?.trim() || undefined,
            status: params?.status,
            billing: params?.billing,
            dateFrom: params?.dateFrom,
            dateTo: params?.dateTo,
            collaboratorId: params?.collaboratorId,
            customerId: params?.customerId,
            technicianId: params?.technicianId,
            sortBy: params?.sortBy,
            sortOrder: params?.sortOrder,
        },
    });

export type ReportStatsDto = {
    openCount: number;
    closedCount: number;
    /** I report chiusi come "Da fatturare": la card della Dashboard li conta a parte. */
    toInvoiceCount: number;
    monthlyRevenue: number;
    /** Incasso al netto del compenso pagato ai tecnici esterni. */
    monthlyNetRevenue: number;
    series: { monthKey: string; value: number; netValue: number }[];
    /**
     * Solo per il mese in corso: l'incasso del mese prima fino allo stesso giorno (`days`), per
     * confrontare periodi uguali. `null` per un mese già chiuso.
     */
    previousMonthToDate: { revenue: number; days: number } | null;
};

export const getReportStats = async (month?: string, signal?: AbortSignal) =>
    (await api.get<ReportStatsDto>("/reports/stats", { params: { month }, signal })).data;
