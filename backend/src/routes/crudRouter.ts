import { Router, type Request, type Response } from "express";
import { z, type ZodType } from "zod";
import { getIdParam, validate } from "./validation";
import { maxPageSize } from "../db/queries/pagination";
import { auditAs, setAuditSubject } from "../middleware/auditContext";

export const idParamsSchema = z.object({
    id: z.coerce.number().int().positive(),
});

/**
 * Il periodo dei resoconti PDF (cliente, collaboratore): due date facoltative `AAAA-MM-GG`.
 * Sta qui, accanto a `idParamsSchema`, perché lo usano router diversi con la stessa forma.
 */
export const printRangeQuerySchema = z.object({
    dateFrom: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    dateTo: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
});

export const listQuerySchema = z.object({
    page: z.coerce.number().int().min(1).optional(),
    pageSize: z.coerce.number().int().min(1).max(maxPageSize).optional(),
    search: z.string().trim().max(255).optional(),
    sortBy: z.string().trim().max(64).optional(),
    sortOrder: z.enum(["asc", "desc"]).optional(),
});

/**
 * Le liste di tabelle che crescono senza limite (clienti, interventi): pagina e dimensione
 * obbligatorie. Senza, la rotta rispondeva con l'intera tabella fino a 5.000 righe (4 MB per gli
 * interventi, stress test del 2026-12-16), e il frontend non la chiedeva più così da tempo.
 * Export e stampe leggono tutte le righe dalla query, non da questa rotta.
 */
export const pagedListQuerySchema = listQuerySchema.extend({
    page: z.coerce.number().int().min(1),
    pageSize: z.coerce.number().int().min(1).max(maxPageSize),
});

type ListParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
};

// Le query di lista restituiscono un array semplice quando non è richiesta la
// paginazione, altrimenti items + totale.
type ListResult<TRow> = TRow[] | { items: TRow[]; totalItems: number };

export const sendListResponse = <TRow>(res: Response, result: ListResult<TRow>, page?: number, pageSize?: number) => {
    if (page == null || pageSize == null || Array.isArray(result)) {
        res.json(result);
        return;
    }

    const { items, totalItems } = result;

    res.json({
        items,
        totalItems,
        page,
        pageSize,
        totalPages: Math.max(1, Math.ceil(totalItems / pageSize)),
    });
};

type CrudQueries<TRow, TCreate, TUpdate, TList extends ListParams> = {
    list: (params: TList) => PromiseLike<ListResult<TRow>>;
    getById: (id: number) => PromiseLike<TRow[]>;
    /** `req` serve a chi deve sapere chi sta creando (es. `req.user!.id` per «aggiunto da»). */
    create: (data: TCreate, req: Request) => PromiseLike<TRow[]>;
    update: (id: number, data: TUpdate) => PromiseLike<TRow[]>;
    remove: (id: number) => PromiseLike<TRow[]>;
};

type CreateCrudRouterOptions<TRow, TCreate, TUpdate, TList extends ListParams> = {
    /** Messaggio 404 mostrato all'utente: va scritto in italiano, non tradotto altrove. */
    notFoundMessage: string;
    queries: CrudQueries<TRow, TCreate, TUpdate, TList>;
    /**
     * Lo schema della query di lista, se oltre a pagina, ricerca e ordinamento ha filtri propri
     * (es. `customerId`): deve estendere `listQuerySchema`, e l'intero oggetto arriva a `list`.
     */
    listQuerySchema?: ZodType;
    createBodySchema: ZodType;
    updateBodySchema: ZodType;
    /**
     * Rotte specifiche dell'entità. Vengono registrate prima di `/:id` perché in
     * Express vince il primo match: un percorso letterale come `/print` altrimenti
     * verrebbe catturato dal parametro.
     */
    extraRoutes?: (router: Router) => void;
    /**
     * Come il registro delle azioni racconta create/modifica/elimina di questa entità: il nome
     * ("cliente") per l'etichetta, e come riconoscere la riga ("#7 Mario Rossi"), che dopo un
     * eliminazione non esiste più da nessun'altra parte.
     */
    audit: { noun: string; describe: (row: TRow) => string };
};

export const createCrudRouter = <TRow, TCreate, TUpdate, TList extends ListParams = ListParams>({
    notFoundMessage,
    queries,
    listQuerySchema: customListQuerySchema = listQuerySchema,
    createBodySchema,
    updateBodySchema,
    extraRoutes,
    audit,
}: CreateCrudRouterOptions<TRow, TCreate, TUpdate, TList>): Router => {
    const router = Router();

    router.get("/", validate({ query: customListQuerySchema }), async (req, res) => {
        const params = req.query as unknown as TList;

        sendListResponse(res, await queries.list(params), params.page, params.pageSize);
    });

    extraRoutes?.(router);

    router.get("/:id", validate({ params: idParamsSchema }), async (req, res) => {
        const id = getIdParam(req);
        const rows = await queries.getById(id);

        if (rows.length === 0) {
            res.status(404).json({ message: notFoundMessage });
            return;
        }

        res.json(rows[0]);
    });

    router.post("/", auditAs(`creato ${audit.noun}`), validate({ body: createBodySchema }), async (req, res) => {
        const created = await queries.create(req.body as TCreate, req);

        setAuditSubject(res, audit.describe(created[0]));
        res.status(201).json(created[0]);
    });

    router.put(
        "/:id",
        auditAs(`modificato ${audit.noun}`),
        validate({ params: idParamsSchema, body: updateBodySchema }),
        async (req, res) => {
            const id = getIdParam(req);
            const updated = await queries.update(id, req.body as TUpdate);

            if (updated.length === 0) {
                res.status(404).json({ message: notFoundMessage });
                return;
            }

            setAuditSubject(res, audit.describe(updated[0]));
            res.json(updated[0]);
        }
    );

    router.delete(
        "/:id",
        auditAs(`eliminato ${audit.noun}`),
        validate({ params: idParamsSchema }),
        async (req, res) => {
            const id = getIdParam(req);
            const deleted = await queries.remove(id);

            if (deleted.length === 0) {
                res.status(404).json({ message: notFoundMessage });
                return;
            }

            setAuditSubject(res, audit.describe(deleted[0]));
            res.json(deleted[0]);
        }
    );

    return router;
};
