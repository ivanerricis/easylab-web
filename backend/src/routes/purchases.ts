import { z } from "zod";
import { auditAs, describeSubject, setAuditSubject } from "../middleware/auditContext";
import {
    createPurchase,
    deletePurchaseById,
    getPurchaseById,
    listPurchases,
    purchaseSortColumns,
    removePurchases,
    restorePurchases,
    updatePurchaseById,
} from "../db/queries/purchase";
import { createCrudRouter, listQuerySchema } from "./crudRouter";
import { validate } from "./validation";

// Stringa vuota = assente: i campi facoltativi del modulo arrivano come "" quando non compilati.
const optionalNote = z
    .string()
    .trim()
    .max(4000)
    .nullable()
    .optional()
    .transform((value) => (value ? value : null));

const nullableCustomerId = z.coerce.number().int().positive().nullable().optional();

const purchaseCreateBodySchema = z
    .object({
        material: z.string().trim().min(1).max(255),
        quantity: z.coerce.number().int().min(1).max(999999).default(1),
        note: optionalNote,
        customerId: nullableCustomerId.transform((value) => value ?? null),
    })
    .strict();

// Nella modifica un campo assente non si tocca: `partial()` dopo il `transform` lo farebbe diventare
// `null` e cancellerebbe il valore, quindi i facoltativi si normalizzano solo se presenti.
const purchaseUpdateBodySchema = z
    .object({
        material: z.string().trim().min(1).max(255).optional(),
        quantity: z.coerce.number().int().min(1).max(999999).optional(),
        note: z.string().trim().max(4000).nullable().optional(),
        customerId: nullableCustomerId,
    })
    .strict()
    .refine((value) => Object.keys(value).length > 0, {
        message: "È necessario specificare almeno un campo",
    })
    .transform((value) => ({
        ...value,
        ...("note" in value ? { note: value.note || null } : {}),
    }));

const purchaseListQuerySchema = listQuerySchema.extend({
    view: z.enum(["active", "history"]).optional(),
    sortBy: z.enum(purchaseSortColumns).optional(),
});

const idsBodySchema = z
    .object({ ids: z.array(z.coerce.number().int().positive()).min(1).max(200) })
    .strict()
    .transform(({ ids }) => ({ ids: [...new Set(ids)] }));

const describeIds = (ids: number[]) => ids.map((id) => `#${id}`).join(", ");

const purchasesRouter = createCrudRouter({
    audit: { noun: "materiale da acquistare", describe: (row) => describeSubject(row.id, row.material) },
    notFoundMessage: "Voce non trovata",
    createBodySchema: purchaseCreateBodySchema,
    updateBodySchema: purchaseUpdateBodySchema,
    listQuerySchema: purchaseListQuerySchema,
    queries: {
        list: (params: z.infer<typeof purchaseListQuerySchema>) => listPurchases(params),
        getById: getPurchaseById,
        // `req.user` c'è sempre: la rotta sta dietro `requireAuth` (app.ts).
        create: (data, req) => createPurchase(data as Parameters<typeof createPurchase>[0], req.user!.id),
        update: updatePurchaseById,
        remove: deletePurchaseById,
    },
    // Prima di `/:id`: «remove» e «restore» sono percorsi letterali.
    extraRoutes: (router) => {
        // Toglie dalla lista (reversibile): le voci restano nello storico.
        router.post(
            "/remove",
            auditAs("tolto materiale da acquistare"),
            validate({ body: idsBodySchema }),
            async (req, res) => {
                const { ids } = req.body as { ids: number[] };
                const removed = await removePurchases(ids, req.user!.id);

                setAuditSubject(res, describeIds(removed.length > 0 ? removed : ids));
                res.json({ ids: removed });
            }
        );

        router.post(
            "/restore",
            auditAs("rimesso in lista materiale da acquistare"),
            validate({ body: idsBodySchema }),
            async (req, res) => {
                const { ids } = req.body as { ids: number[] };
                const restored = await restorePurchases(ids);

                setAuditSubject(res, describeIds(restored.length > 0 ? restored : ids));
                res.json({ ids: restored });
            }
        );
    },
});

export default purchasesRouter;
