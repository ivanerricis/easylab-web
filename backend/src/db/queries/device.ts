import { asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "../index";
import { deviceTable } from "../schema";
import type { NewDevice, UpdateDevice } from "../types";
import { takeUnpaginated } from "./pagination";
import { containsText, parseIdSearch } from "./search";

type ListDevicesParams = {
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
const deviceOrderBy = (sortBy: string | undefined, sortOrder: "asc" | "desc" | undefined) => {
    const direction = sortOrder === "desc" ? desc : asc;

    // L'id come ultimo criterio: con nomi o date uguali la pagina successiva non deve poter
    // riordinare le righe e ripeterne o saltarne una.
    switch (sortBy) {
        case "id":
            return [direction(deviceTable.id)];
        case "name":
            return [direction(deviceTable.name), asc(deviceTable.id)];
        case "createdAt":
            return [direction(deviceTable.created_at), asc(deviceTable.id)];
        default:
            // Senza ordinamento richiesto resta quello di sempre: per nome.
            return [asc(deviceTable.name), asc(deviceTable.id)];
    }
};

export const listDevices = async ({ page, pageSize, search, sortBy, sortOrder }: ListDevicesParams) => {
    const trimmedSearch = search?.trim();
    const searchPattern = `%${trimmedSearch ?? ""}%`;
    const idSearch = trimmedSearch ? parseIdSearch(trimmedSearch) : null;
    const searchConditions = trimmedSearch
        ? [...(idSearch != null ? [eq(deviceTable.id, idSearch)] : []), containsText(deviceTable.name, searchPattern)]
        : [];
    const whereClause = searchConditions.length > 0 ? or(...searchConditions) : undefined;
    const baseQuery = db
        .select()
        .from(deviceTable)
        .where(whereClause)
        .orderBy(...deviceOrderBy(sortBy, sortOrder));

    if (page == null || pageSize == null) {
        return takeUnpaginated(baseQuery, "devices");
    }

    const [items, totalCountRows] = await Promise.all([
        baseQuery.limit(pageSize).offset((page - 1) * pageSize),
        db
            .select({ total: sql<number>`count(*)` })
            .from(deviceTable)
            .where(whereClause),
    ]);

    return {
        items,
        totalItems: Number(totalCountRows[0]?.total ?? 0),
    };
};

export const getDeviceById = (id: number) => db.select().from(deviceTable).where(eq(deviceTable.id, id));

export const createDevice = (data: NewDevice) => db.insert(deviceTable).values(data).returning();

export const updateDeviceById = (id: number, data: UpdateDevice) =>
    db.update(deviceTable).set(data).where(eq(deviceTable.id, id)).returning();

export const deleteDeviceById = (id: number) => db.delete(deviceTable).where(eq(deviceTable.id, id)).returning();
