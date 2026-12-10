import { api, signalArgs } from "./client";
import type { PaginatedResponse } from "./client";
import type { InterventionState } from "@/lib/interventionStates";
import type {
    InterventionDto,
    InterventionSettlement,
    InterventionStatus,
    InterventionType,
    LinkedDeviceDto,
    PaymentMethod,
} from "@/types/dtos";

type InterventionEntityDto = {
    id: number;
    type: InterventionType;
    description: string | null;
    /** Il problema riscontrato: per l'assistenza in sede o da remoto; nel laboratorio solo con il difetto «Altro». */
    problem: string | null;
    /** Annotazioni libere, facoltative per qualunque tipo e stato. */
    note: string | null;
    // I campi del laboratorio (tipo `lab`): `null` / `false` sugli altri tipi.
    deviceId: number | null;
    issueId: number | null;
    password: string | null;
    dataBackup: boolean;
    charger: boolean;
    alerted: boolean;
    pickedUp: boolean;
    technicianId: number | null;
    technicianPrice: number | null;
    /** Facoltativo per qualunque tipo di intervento. */
    price: number | null;
    /** Come si è pagato: conta solo con Pagato, Da fatturare e Fatturato; `non_paid` = "con la fattura". */
    paymentMethod: PaymentMethod;
    /** Lo stato di chiusura; `null` = aperto (0054). */
    settlement: InterventionSettlement | null;
    /** Numero e data (YYYY-MM-DD) della fattura emessa: solo con `settlement` = `invoiced`. */
    invoiceNumber: string | null;
    invoiceDate: string | null;
    status: InterventionStatus;
    interventionDate: string;
    startTime: string | null;
    endTime: string | null;
    customerId: number;
    /** `null` solo su un intervento in laboratorio ancora aperto. */
    collaboratorId: number | null;
    /** Il contratto di assistenza a cui sono imputate le ore, se c'è. */
    contractId: number | null;
    /** Il dispositivo su cui si è intervenuti: uno di quelli del contratto, che c'è se c'è il contratto. */
    customerDeviceId: number | null;
    created_at: string;
    updated_at: string | null;
};

export type InterventionCreateInput = {
    type: InterventionType;
    description?: string | null;
    problem?: string | null;
    note?: string | null;
    price?: number | null;
    paymentMethod?: PaymentMethod;
    /**
     * La chiusura scelta (`null` = aperto). Mai `status`, `paid`, `toInvoice` né `invoiced`: il
     * corpo è `.strict()` e il server ricava lo stato da `settlement`, azzerando ciò che non prevede.
     */
    settlement?: InterventionSettlement | null;
    invoiceNumber?: string | null;
    invoiceDate?: string | null;
    customerId: number;
    /** Solo un intervento in laboratorio aperto può non averlo (`null`); alla chiusura serve. */
    collaboratorId: number | null;
    // Il laboratorio (tipo `lab`): il server li toglie sugli altri tipi.
    deviceId?: number | null;
    issueId?: number | null;
    password?: string | null;
    dataBackup?: boolean;
    charger?: boolean;
    alerted?: boolean;
    pickedUp?: boolean;
    /** `null` toglie il tecnico esterno e il suo prezzo. */
    technicianId?: number | null;
    /** Solo con un tecnico; senza il server rifiuta il prezzo. */
    technicianPrice?: number | null;
    /** `null` scollega l'intervento dal contratto; assente lo lascia com'è. */
    contractId?: number | null;
    /** `null` toglie il dispositivo; assente lo lascia com'è. Solo con un contratto che lo ha fra i suoi. */
    customerDeviceId?: number | null;
    interventionDate?: string | null;
    startTime?: string | null;
    endTime?: string | null;
};

export type InterventionSortBy = "createdAt" | "interventionDate" | "customer" | "status";

export type ListInterventionsParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    /** `scheduled`/`completed` sono i vecchi valori del filtro, ancora accettati dal server; gli stati sono quelli del filtro "Stato". */
    status?: "all" | InterventionState | InterventionStatus;
    type?: "all" | InterventionType;
    dateFrom?: string;
    dateTo?: string;
    scheduledDate?: string;
    /** Intervallo sulla data dell'intervento; `dateFrom`/`dateTo` filtrano invece la data di creazione. */
    scheduledFrom?: string;
    scheduledTo?: string;
    /** Solo gli interventi assegnati a quel collaboratore: lo usa la sua scheda. */
    collaboratorId?: number;
    /** Solo gli interventi di quel cliente: lo usa la sua pagina degli interventi. */
    customerId?: number;
    /** Solo gli interventi imputati a quel contratto: lo usa la scheda del contratto. */
    contractId?: number;
    /** Solo gli interventi in laboratorio affidati a quel tecnico esterno: lo usa la sua scheda. */
    technicianId?: number;
    /** `to_invoice`: solo i pagati, da fatturare e non ancora fatturati (la card della dashboard). */
    billing?: "to_invoice";
    sortBy?: InterventionSortBy;
    sortOrder?: "asc" | "desc";
    /**
     * Annulla la richiesta quando il chiamante la supera con una più recente o smonta la
     * pagina: senza, il server porta comunque a termine una lista che nessuno leggerà.
     * Lo fornisce `usePaginatedRows`.
     */
    signal?: AbortSignal;
};

/**
 * Gli importi che il database tiene come `numeric` possono arrivare come testo: i totali del
 * laboratorio (prezzo, compenso del tecnico, somma) si riportano a numeri, come i report di prima.
 */
const normalizeInterventionRow = (row: InterventionDto): InterventionDto => ({
    ...row,
    price: row.price == null ? null : Number(row.price),
    technicianPrice: row.technicianPrice == null ? null : Number(row.technicianPrice),
    totalPrice: row.totalPrice == null ? null : Number(row.totalPrice),
});

export function listInterventions(): Promise<InterventionDto[]>;
export function listInterventions(params: ListInterventionsParams): Promise<PaginatedResponse<InterventionDto>>;
export async function listInterventions(params?: ListInterventionsParams) {
    if (!params) {
        const response = await api.get<InterventionDto[]>("/interventions");
        return response.data.map(normalizeInterventionRow);
    }

    const response = await api.get<PaginatedResponse<InterventionDto>>("/interventions", {
        params: {
            page: params.page ?? 1,
            pageSize: params.pageSize ?? 1000,
            search: params.search?.trim() || undefined,
            status: params.status,
            type: params.type,
            dateFrom: params.dateFrom,
            dateTo: params.dateTo,
            scheduledDate: params.scheduledDate,
            scheduledFrom: params.scheduledFrom,
            scheduledTo: params.scheduledTo,
            collaboratorId: params.collaboratorId,
            customerId: params.customerId,
            contractId: params.contractId,
            technicianId: params.technicianId,
            billing: params.billing,
            sortBy: params.sortBy,
            sortOrder: params.sortOrder,
        },
        signal: params.signal,
    });

    return { ...response.data, items: response.data.items.map(normalizeInterventionRow) };
}

/** L'intervento come lo restituisce `GET /interventions/:id`: con i nomi di cliente e collaboratore. */
type InterventionDetailDto = InterventionEntityDto & {
    customerName: string | null;
    customerPhone: string | null;
    collaboratorName: string | null;
    // I nomi del laboratorio: il dispositivo e il difetto del catalogo, il tecnico esterno.
    device: string | null;
    issue: string | null;
    technicianName: string | null;
    /** Il dispositivo su cui si è intervenuti, se indicato. */
    customerDevice: LinkedDeviceDto | null;
};

export const getIntervention = async (id: number, signal?: AbortSignal) =>
    (await api.get<InterventionDetailDto>(`/interventions/${id}`, ...signalArgs(signal))).data;

export const createIntervention = async (payload: InterventionCreateInput) =>
    (await api.post<InterventionEntityDto>("/interventions", payload)).data;

export const updateIntervention = async (id: number, payload: Partial<InterventionCreateInput>) =>
    (await api.put<InterventionEntityDto>(`/interventions/${id}`, payload)).data;

export const deleteIntervention = async (id: number) =>
    (await api.delete<InterventionEntityDto>(`/interventions/${id}`)).data;

export const getInterventionPrintUrl = (id: number) => api.getUri({ url: `/interventions/${id}/print` });

/** Gli stessi filtri della lista, meno pagina e dimensione pagina: esporta tutto ciò che li passa. */
export type InterventionExportParams = Pick<
    ListInterventionsParams,
    "status" | "type" | "dateFrom" | "dateTo" | "collaboratorId" | "customerId" | "technicianId" | "billing"
>;

export const getInterventionsExportUrl = (params?: InterventionExportParams) =>
    api.getUri({
        url: "/interventions/export.csv",
        params: {
            status: params?.status,
            type: params?.type,
            dateFrom: params?.dateFrom,
            dateTo: params?.dateTo,
            collaboratorId: params?.collaboratorId,
            customerId: params?.customerId,
            technicianId: params?.technicianId,
            billing: params?.billing,
        },
    });

export const sendInterventionEmail = async (id: number) =>
    (await api.post<{ message: string }>(`/interventions/${id}/send-email`)).data;

export type InterventionStatsDto = {
    scheduledCount: number;
    completedCount: number;
    /** Pagati, da fatturare e non ancora fatturati: la card "Da fatturare" della dashboard. */
    toInvoiceCount: number;
    /** Solo gli interventi in laboratorio: le card della dashboard. */
    lab: { openCount: number; toInvoiceCount: number; closedCount: number };
    /** Incasso del mese su tutti gli interventi chiusi con un incasso (pagati, da fatturare, fatturati). */
    monthlyRevenue: number;
    /** Lo stesso incasso al netto del compenso pagato ai tecnici esterni. */
    monthlyNetRevenue: number;
    series: { monthKey: string; value: number; netValue: number }[];
    /**
     * Solo per il mese in corso: l'incasso del mese prima fino allo stesso giorno (`days`), per
     * confrontare periodi uguali. `null` per un mese già chiuso.
     */
    previousMonthToDate: { revenue: number; days: number } | null;
};

/** I numeri della dashboard: contatori e, per il mese chiesto (`AAAA-MM`, di default il corrente), gli incassi. */
export const getInterventionStats = async (month?: string, signal?: AbortSignal) =>
    (await api.get<InterventionStatsDto>("/interventions/stats", { params: { month }, signal })).data;
