import { asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "../index";
import { IssueTable } from "../schema";
import type { NewIssue, UpdateIssue } from "../types";
import { isCatchAllIssueDescription, protectedIssueError } from "../../services/issueCatalog";
import { takeUnpaginated } from "./pagination";
import { containsText, parseIdSearch } from "./search";

type ListIssuesParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    /** Arriva da `listQuerySchema` come stringa libera: un valore fuori elenco vale l'ordine di serie. */
    sortBy?: string;
    sortOrder?: "asc" | "desc";
};

/**
 * Le colonne che l'intestazione della tabella può ordinare: un `switch` e non il nome della colonna
 * preso dall'indirizzo, così `sortBy` non arriva mai dentro la query.
 */
const issueOrderBy = (sortBy: string | undefined, sortOrder: "asc" | "desc" | undefined) => {
    const direction = sortOrder === "desc" ? desc : asc;

    // L'id come ultimo criterio (decrescente, come l'ordine di serie): a pari data o descrizione
    // la pagina successiva non deve poter riordinare le righe.
    switch (sortBy) {
        case "id":
            return [direction(IssueTable.id)];
        case "description":
            return [direction(IssueTable.description), desc(IssueTable.id)];
        case "createdAt":
            return [direction(IssueTable.created_at), desc(IssueTable.id)];
        default:
            // Senza ordinamento richiesto resta quello di sempre: le più recenti in cima.
            return [desc(IssueTable.created_at), desc(IssueTable.id)];
    }
};

export const listIssues = async ({ page, pageSize, search, sortBy, sortOrder }: ListIssuesParams) => {
    const trimmedSearch = search?.trim();
    const searchPattern = `%${trimmedSearch ?? ""}%`;
    const idSearch = trimmedSearch ? parseIdSearch(trimmedSearch) : null;
    const searchConditions = trimmedSearch
        ? [
              ...(idSearch != null ? [eq(IssueTable.id, idSearch)] : []),
              containsText(IssueTable.description, searchPattern),
          ]
        : [];
    const whereClause = searchConditions.length > 0 ? or(...searchConditions) : undefined;
    const baseQuery = db
        .select()
        .from(IssueTable)
        .where(whereClause)
        .orderBy(...issueOrderBy(sortBy, sortOrder));

    if (page == null || pageSize == null) {
        return takeUnpaginated(baseQuery, "issues");
    }

    const [items, totalCountRows] = await Promise.all([
        baseQuery.limit(pageSize).offset((page - 1) * pageSize),
        db
            .select({ total: sql<number>`count(*)` })
            .from(IssueTable)
            .where(whereClause),
    ]);

    return {
        items,
        totalItems: Number(totalCountRows[0]?.total ?? 0),
    };
};

export const getIssueById = (id: number) => db.select().from(IssueTable).where(eq(IssueTable.id, id));

export const createIssue = (data: NewIssue) => db.insert(IssueTable).values(data).returning();

export const updateIssueById = async (id: number, data: UpdateIssue) => {
    if (typeof data.description === "string") {
        const [existing] = await getIssueById(id);
        if (
            existing &&
            isCatchAllIssueDescription(existing.description) &&
            !isCatchAllIssueDescription(data.description)
        ) {
            throw protectedIssueError();
        }
    }
    return db.update(IssueTable).set(data).where(eq(IssueTable.id, id)).returning();
};

export const deleteIssueById = async (id: number) => {
    const [existing] = await getIssueById(id);
    if (existing && isCatchAllIssueDescription(existing.description)) {
        throw protectedIssueError();
    }
    return db.delete(IssueTable).where(eq(IssueTable.id, id)).returning();
};
