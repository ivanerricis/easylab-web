import { asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "../index";
import { collaboratorTable } from "../schema";
import type { NewCollaborator, UpdateCollaborator } from "../types";
import { takeUnpaginated } from "./pagination";
import { containsText, parseIdSearch } from "./search";

type ListCollaboratorsParams = {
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
const collaboratorOrderBy = (sortBy: string | undefined, sortOrder: "asc" | "desc" | undefined) => {
    const direction = sortOrder === "desc" ? desc : asc;

    // L'id come ultimo criterio: con nomi uguali (o date uguali) la pagina successiva non deve
    // poter riordinare le righe e ripeterne o saltarne una.
    switch (sortBy) {
        case "id":
            return [direction(collaboratorTable.id)];
        case "firstName":
            return [
                direction(collaboratorTable.firstName),
                direction(collaboratorTable.lastName),
                asc(collaboratorTable.id),
            ];
        case "lastName":
            return [
                direction(collaboratorTable.lastName),
                direction(collaboratorTable.firstName),
                asc(collaboratorTable.id),
            ];
        case "createdAt":
            return [direction(collaboratorTable.created_at), asc(collaboratorTable.id)];
        default:
            // Senza ordinamento richiesto resta quello di sempre: per nome e cognome.
            return [asc(collaboratorTable.firstName), asc(collaboratorTable.lastName), asc(collaboratorTable.id)];
    }
};

export const listCollaborators = async ({ page, pageSize, search, sortBy, sortOrder }: ListCollaboratorsParams) => {
    const trimmedSearch = search?.trim();
    const searchPattern = `%${trimmedSearch ?? ""}%`;
    const idSearch = trimmedSearch ? parseIdSearch(trimmedSearch) : null;
    const searchConditions = trimmedSearch
        ? [
              ...(idSearch != null ? [eq(collaboratorTable.id, idSearch)] : []),
              containsText(collaboratorTable.firstName, searchPattern),
              containsText(collaboratorTable.lastName, searchPattern),
              containsText(collaboratorTable.phoneNumber, searchPattern),
          ]
        : [];
    const whereClause = searchConditions.length > 0 ? or(...searchConditions) : undefined;
    const baseQuery = db
        .select()
        .from(collaboratorTable)
        .where(whereClause)
        .orderBy(...collaboratorOrderBy(sortBy, sortOrder));

    if (page == null || pageSize == null) {
        return takeUnpaginated(baseQuery, "collaborators");
    }

    const [items, totalCountRows] = await Promise.all([
        baseQuery.limit(pageSize).offset((page - 1) * pageSize),
        db
            .select({ total: sql<number>`count(*)` })
            .from(collaboratorTable)
            .where(whereClause),
    ]);

    return {
        items,
        totalItems: Number(totalCountRows[0]?.total ?? 0),
    };
};

export const getCollaboratorById = (id: number) =>
    db.select().from(collaboratorTable).where(eq(collaboratorTable.id, id));

export const createCollaborator = (data: NewCollaborator) => db.insert(collaboratorTable).values(data).returning();

export const updateCollaboratorById = (id: number, data: UpdateCollaborator) =>
    db.update(collaboratorTable).set(data).where(eq(collaboratorTable.id, id)).returning();

export const deleteCollaboratorById = (id: number) =>
    db.delete(collaboratorTable).where(eq(collaboratorTable.id, id)).returning();
