import { asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "../index";
import { technicianTable } from "../schema";
import type { NewTechnician, UpdateTechnician } from "../types";
import { takeUnpaginated } from "./pagination";
import { containsText, parseIdSearch } from "./search";

type ListTechniciansParams = {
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
const technicianOrderBy = (sortBy: string | undefined, sortOrder: "asc" | "desc" | undefined) => {
    const direction = sortOrder === "desc" ? desc : asc;

    // L'id come ultimo criterio: con nomi uguali (o date uguali) la pagina successiva non deve
    // poter riordinare le righe e ripeterne o saltarne una.
    switch (sortBy) {
        case "id":
            return [direction(technicianTable.id)];
        case "firstName":
            return [direction(technicianTable.firstName), direction(technicianTable.lastName), asc(technicianTable.id)];
        case "lastName":
            return [direction(technicianTable.lastName), direction(technicianTable.firstName), asc(technicianTable.id)];
        case "createdAt":
            return [direction(technicianTable.created_at), asc(technicianTable.id)];
        default:
            // Senza ordinamento richiesto resta quello di sempre: per nome e cognome.
            return [asc(technicianTable.firstName), asc(technicianTable.lastName), asc(technicianTable.id)];
    }
};

export const listTechnicians = async ({ page, pageSize, search, sortBy, sortOrder }: ListTechniciansParams) => {
    const trimmedSearch = search?.trim();
    const searchPattern = `%${trimmedSearch ?? ""}%`;
    const idSearch = trimmedSearch ? parseIdSearch(trimmedSearch) : null;
    const searchConditions = trimmedSearch
        ? [
              ...(idSearch != null ? [eq(technicianTable.id, idSearch)] : []),
              containsText(technicianTable.firstName, searchPattern),
              containsText(technicianTable.lastName, searchPattern),
              containsText(technicianTable.phoneNumber, searchPattern),
              containsText(technicianTable.vatNumber, searchPattern),
          ]
        : [];
    const whereClause = searchConditions.length > 0 ? or(...searchConditions) : undefined;
    const baseQuery = db
        .select()
        .from(technicianTable)
        .where(whereClause)
        .orderBy(...technicianOrderBy(sortBy, sortOrder));

    if (page == null || pageSize == null) {
        return takeUnpaginated(baseQuery, "technicians");
    }

    const [items, totalCountRows] = await Promise.all([
        baseQuery.limit(pageSize).offset((page - 1) * pageSize),
        db
            .select({ total: sql<number>`count(*)` })
            .from(technicianTable)
            .where(whereClause),
    ]);

    return {
        items,
        totalItems: Number(totalCountRows[0]?.total ?? 0),
    };
};

export const getTechnicianById = (id: number) => db.select().from(technicianTable).where(eq(technicianTable.id, id));

export const createTechnician = (data: NewTechnician) => db.insert(technicianTable).values(data).returning();

export const updateTechnicianById = (id: number, data: UpdateTechnician) =>
    db.update(technicianTable).set(data).where(eq(technicianTable.id, id)).returning();

export const deleteTechnicianById = (id: number) =>
    db.delete(technicianTable).where(eq(technicianTable.id, id)).returning();
