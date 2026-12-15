import { z } from "zod";
import { describeSubject } from "../middleware/auditContext";
import {
    createCustomerDevice,
    deleteCustomerDeviceById,
    getCustomerDeviceById,
    listCustomerDevices,
    updateCustomerDeviceById,
} from "../db/queries/customerDevice";
import { customerDeviceTypes } from "../db/schema";
import { createCrudRouter, listQuerySchema } from "./crudRouter";

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

// Il formato non basta: "2026-02-31" lo passa e Postgres lo rifiuterebbe con un 500.
const isRealDay = (value: string) => {
    const parsed = new Date(`${value}T00:00:00Z`);

    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
};

// Facoltativa: stringa vuota o null = nessuna data.
const optionalDay = z
    .union([
        z.literal(""),
        z.string().regex(dateRegex).refine(isRealDay, { message: "La data di installazione non è valida" }),
    ])
    .nullable()
    .optional();

// Stringa vuota = assente: i campi facoltativi del modulo arrivano come "" quando non compilati.
const optionalText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .nullable()
        .optional()
        .transform((value) => (value ? value : null));

const customerDeviceBodyShape = {
    type: z.enum(customerDeviceTypes),
    name: z.string().trim().min(1).max(255),
    // Facoltativo: dal «+» dell'intervento spesso non lo si ha sotto mano.
    serialNumber: optionalText(255),
    model: optionalText(255),
    installDate: optionalDay.transform((value) => (value ? value : null)),
    note: optionalText(4000),
};

const customerDeviceCreateBodySchema = z
    .object({ ...customerDeviceBodyShape, customerId: z.coerce.number().int().positive() })
    .strict();

// Il cliente non si cambia: i collegamenti ai contratti sono vincolati al cliente del dispositivo.
// `partial()` dopo il `transform`: un campo facoltativo assente non deve diventare `null` (cancellerebbe il valore).
const customerDeviceUpdateBodySchema = z
    .object({
        type: customerDeviceBodyShape.type.optional(),
        name: customerDeviceBodyShape.name.optional(),
        serialNumber: z
            .string()
            .trim()
            .max(255)
            .nullable()
            .optional()
            .transform((value) => (value === "" ? null : value)),
        model: z.string().trim().max(255).nullable().optional(),
        installDate: optionalDay,
        note: z.string().trim().max(4000).nullable().optional(),
    })
    .strict()
    .refine((value) => Object.keys(value).length > 0, {
        message: "È necessario specificare almeno un campo",
    })
    .transform((value) => ({
        ...value,
        ...("model" in value ? { model: value.model || null } : {}),
        ...("installDate" in value ? { installDate: value.installDate || null } : {}),
        ...("note" in value ? { note: value.note || null } : {}),
    }));

const customerDeviceListQuerySchema = listQuerySchema.extend({
    customerId: z.coerce.number().int().positive().optional(),
    type: z.enum(["all", ...customerDeviceTypes]).optional(),
    // Le stesse chiavi di `sortColumns` in `listCustomerDevices` (non importate: il test mocka quel modulo).
    sortBy: z.enum(["name", "type", "customer", "model", "serialNumber", "installDate", "createdAt"]).optional(),
});

const customerDevicesRouter = createCrudRouter({
    audit: { noun: "dispositivo del cliente", describe: (row) => describeSubject(row.id, row.name) },
    notFoundMessage: "Dispositivo non trovato",
    createBodySchema: customerDeviceCreateBodySchema,
    updateBodySchema: customerDeviceUpdateBodySchema,
    listQuerySchema: customerDeviceListQuerySchema,
    queries: {
        list: (params: z.infer<typeof customerDeviceListQuerySchema>) => listCustomerDevices(params),
        getById: getCustomerDeviceById,
        create: createCustomerDevice,
        update: updateCustomerDeviceById,
        remove: deleteCustomerDeviceById,
    },
});

export default customerDevicesRouter;
