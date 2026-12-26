import { Router } from "express";
import { z } from "zod";
import { searchActiveFiles } from "../db/queries/customerFile";
import { validate, validatedQuery } from "./validation";

/**
 * `GET /api/customer-files?search=fattura&pageSize=5`: i file dei clienti per nome, in tutti i
 * clienti, per il gruppo «File» della ricerca globale. Il resto delle rotte dei file sta sotto il
 * cliente (`routes/customerFiles.ts`); questa no, perché qui il cliente non lo si sa ancora.
 * Solo lettura, quindi niente registro attività, come le altre liste.
 */
const customerFileSearchRouter = Router();

const searchQuerySchema = z.object({
    search: z.string().trim().max(255).default(""),
    pageSize: z.coerce.number().int().min(1).max(50).default(5),
});

customerFileSearchRouter.get("/", validate({ query: searchQuerySchema }), async (req, res) => {
    const { search, pageSize } = validatedQuery<typeof searchQuerySchema>(req);

    // Come la ricerca globale: con meno di due caratteri un "contiene" trova quasi tutto.
    if (search.length < 2) {
        res.json({ items: [] });
        return;
    }

    res.json({ items: await searchActiveFiles(search, pageSize) });
});

export default customerFileSearchRouter;
