import type { CustomerDeviceDto, CustomerDeviceType } from "@/types/dtos";
import { createEntityApi } from "./client";
import type { EntityListParams } from "./client";

type CustomerDeviceCreateInput = {
    type: CustomerDeviceType;
    name: string;
    serialNumber?: string | null;
    model?: string | null;
    installDate?: string | null;
    note?: string | null;
    customerId: number;
};

/** Il cliente di un dispositivo non si cambia: il server rifiuta il campo. */
type CustomerDeviceUpdateInput = Partial<Omit<CustomerDeviceCreateInput, "customerId">>;

export type ListCustomerDevicesParams = EntityListParams & {
    customerId?: number;
    type?: "all" | CustomerDeviceType;
    sortBy?: CustomerDeviceSortBy;
    sortOrder?: "asc" | "desc";
};

/** I campi per cui l'elenco dei dispositivi sa ordinare (`sortColumns` in `listCustomerDevices`). */
export type CustomerDeviceSortBy =
    "name" | "type" | "customer" | "model" | "serialNumber" | "installDate" | "createdAt";

// Le chiamate vengono tutte da `createEntityApi` (vedi `client.ts`).
const customerDevicesApi = createEntityApi<
    CustomerDeviceDto,
    CustomerDeviceCreateInput,
    CustomerDeviceUpdateInput,
    ListCustomerDevicesParams
>("/customer-devices", {
    extraListParams: ({ customerId, type }) => ({ customerId, type }),
});

/** Senza parametri l'elenco completo, con i parametri la pagina. Sono i dispositivi dei clienti, non il catalogo degli interventi. */
export const listCustomerDevices = customerDevicesApi.list;
export const createCustomerDevice = customerDevicesApi.create;
export const updateCustomerDevice = customerDevicesApi.update;
export const deleteCustomerDevice = customerDevicesApi.remove;
