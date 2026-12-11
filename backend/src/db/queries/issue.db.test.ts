import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../index";
import { IssueTable } from "../schema";
import { insertIssue } from "../../test/db/fixtures";
import { createIssue, deleteIssueById, listIssues, updateIssueById } from "./issue";

describe("createIssue: unicità della descrizione", () => {
    it("rifiuta una descrizione duplicata solo per maiuscole/minuscole", async () => {
        await insertIssue("Schermo rotto");

        await expect(createIssue({ description: "schermo rotto" })).rejects.toMatchObject({
            cause: { code: "23505" },
        });
    });

    it("accetta descrizioni distinte", async () => {
        await insertIssue("Schermo rotto");

        await expect(createIssue({ description: "Batteria da sostituire" })).resolves.toEqual([
            expect.objectContaining({ description: "Batteria da sostituire" }),
        ]);
    });

    // La rotta dei difetti non controlla più a mano il doppione della voce generica: si affida a
    // questo indice. Se un giorno sparisse, questi due test se ne accorgerebbero.
    it('rifiuta un secondo "altro" accanto ad "Altro", anche per rinomina', async () => {
        await insertIssue("Altro");
        const other = await insertIssue("Schermo rotto");

        await expect(createIssue({ description: "ALTRO" })).rejects.toMatchObject({ cause: { code: "23505" } });
        await expect(updateIssueById(other.id, { description: "altro" })).rejects.toMatchObject({
            cause: { code: "23505" },
        });
    });
});

describe("protezione della voce generica del catalogo difetti", () => {
    // Prima la protezione stava nelle rotte (mock del query layer, vedi issues.test.ts); ora
    // vive qui, quindi va provata contro il database vero, non contro un mock che le farebbe
    // solo da eco.
    it('rifiuta di eliminare "Altro"', async () => {
        const altro = await insertIssue("Altro");

        await expect(deleteIssueById(altro.id)).rejects.toMatchObject({ statusCode: 409 });
    });

    it('rifiuta di rinominare "Altro" in qualcos\'altro', async () => {
        const altro = await insertIssue("Altro");

        await expect(updateIssueById(altro.id, { description: "Generico" })).rejects.toMatchObject({
            statusCode: 409,
        });
    });

    it("lascia eliminare e rinominare un difetto qualunque", async () => {
        const normale = await insertIssue("Schermo rotto");

        await expect(updateIssueById(normale.id, { description: "Schermo crepato" })).resolves.toEqual([
            expect.objectContaining({ description: "Schermo crepato" }),
        ]);
        await expect(deleteIssueById(normale.id)).resolves.toEqual([expect.objectContaining({ id: normale.id })]);
    });
});

describe("listIssues: ricerca, ordinamento e paginazione", () => {
    const findIds = async (params: Omit<Parameters<typeof listIssues>[0], "page" | "pageSize">) => {
        const result = await listIssues({ page: 1, pageSize: 100, ...params });

        if (Array.isArray(result)) {
            throw new Error("attesa una lista paginata");
        }

        return result.items.map((item) => item.id).sort((a, b) => a - b);
    };

    it("trova per descrizione, senza distinguere maiuscole e minuscole", async () => {
        const target = await insertIssue("Schermo Zefiro rotto");
        await insertIssue();

        expect(await findIds({ search: "zefiro" })).toEqual([target.id]);
        expect(await findIds({ search: "ZEFIRO" })).toEqual([target.id]);
    });

    it("un numero trova il guasto con quell'id, non quelli che lo contengono", async () => {
        const issues = [];
        for (let index = 0; index < 12; index += 1) {
            issues.push(await insertIssue());
        }

        expect(await findIds({ search: "1" })).toEqual([issues[0].id]);
    });

    it("ordina dal più recente se non si chiede altro", async () => {
        const oldest = await insertIssue();
        const newest = await insertIssue();

        const result = await listIssues({ page: 1, pageSize: 10 });

        expect(Array.isArray(result) ? [] : result.items.map((item) => item.id)).toEqual([newest.id, oldest.id]);
    });

    it("pagina i risultati e conta tutte le righe", async () => {
        const issues = [
            await insertIssue(),
            await insertIssue(),
            await insertIssue(),
            await insertIssue(),
            await insertIssue(),
        ];

        const secondPage = await listIssues({ page: 2, pageSize: 2 });
        const beyond = await listIssues({ page: 4, pageSize: 2 });

        // Dal più recente: 5 4 | 3 2 | 1
        expect(secondPage).toMatchObject({ totalItems: 5, items: [{ id: issues[2].id }, { id: issues[1].id }] });
        expect(beyond).toEqual({ items: [], totalItems: 5 });
    });

    it("senza paginazione restituisce l'elenco intero", async () => {
        await insertIssue();
        await insertIssue();

        const result = await listIssues({});

        expect(Array.isArray(result)).toBe(true);
        expect(result).toHaveLength(2);
    });
});

describe("listIssues: ordinamento dalle intestazioni", () => {
    const orderedIds = async (params: Omit<Parameters<typeof listIssues>[0], "page" | "pageSize">) => {
        const result = await listIssues({ page: 1, pageSize: 100, ...params });

        return Array.isArray(result) ? [] : result.items.map((item) => item.id);
    };

    it("per descrizione, nei due versi", async () => {
        const zeta = await insertIssue("Zeta");
        const alfa = await insertIssue("Alfa");

        expect(await orderedIds({ sortBy: "description", sortOrder: "asc" })).toEqual([alfa.id, zeta.id]);
        expect(await orderedIds({ sortBy: "description", sortOrder: "desc" })).toEqual([zeta.id, alfa.id]);
    });

    it("per data di creazione e per id", async () => {
        const old = await insertIssue("Zeta");
        const recent = await insertIssue("Alfa");
        await db
            .update(IssueTable)
            .set({ created_at: new Date("2020-01-01T00:00:00Z") })
            .where(eq(IssueTable.id, old.id));

        expect(await orderedIds({ sortBy: "createdAt", sortOrder: "asc" })).toEqual([old.id, recent.id]);
        expect(await orderedIds({ sortBy: "createdAt", sortOrder: "desc" })).toEqual([recent.id, old.id]);
        expect(await orderedIds({ sortBy: "id", sortOrder: "asc" })).toEqual([old.id, recent.id]);
    });

    it("un campo fuori elenco vale l'ordine di serie: i più recenti in cima", async () => {
        const first = await insertIssue("Zeta");
        const second = await insertIssue("Alfa");

        expect(await orderedIds({ sortBy: "nope", sortOrder: "asc" })).toEqual([second.id, first.id]);
        expect(await orderedIds({})).toEqual([second.id, first.id]);
    });
});
