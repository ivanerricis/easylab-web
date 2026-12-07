import { and, asc, desc, eq, or, sql } from "drizzle-orm";
import { db } from "../index";
import { customerTable, type CustomerKind } from "../schema";
import type { NewCustomer, UpdateCustomer } from "../types";
import { takeUnpaginated, type UnpaginatedLimit } from "./pagination";
import { containsText, containsTextAccentInsensitive, matchesAllWords, parseIdSearch } from "./search";

type ListCustomersParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    /** Solo privati o solo aziende; senza, tutti. */
    kind?: CustomerKind;
    /** Tetto e comportamento senza paginazione: gli export passano `exportRowLimit`. */
    unpaginatedLimit?: UnpaginatedLimit;
};

export const listCustomers = async ({
    page,
    pageSize,
    search,
    sortBy = "createdAt",
    sortOrder = "desc",
    kind,
    unpaginatedLimit,
}: ListCustomersParams) => {
    const trimmedSearch = search?.trim();
    const searchPattern = `%${trimmedSearch ?? ""}%`;
    const idSearch = trimmedSearch ? parseIdSearch(trimmedSearch) : null;
    const wordsCondition = trimmedSearch
        ? matchesAllWords([customerTable.companyName, customerTable.firstName, customerTable.lastName], trimmedSearch)
        : undefined;
    const searchConditions = trimmedSearch
        ? [
              ...(idSearch != null ? [eq(customerTable.id, idSearch)] : []),
              containsTextAccentInsensitive(customerTable.companyName, searchPattern),
              containsTextAccentInsensitive(customerTable.firstName, searchPattern),
              containsTextAccentInsensitive(customerTable.lastName, searchPattern),
              containsText(customerTable.phoneNumber, searchPattern),
              containsText(customerTable.phoneNumberSecondary, searchPattern),
              containsText(customerTable.email, searchPattern),
              containsTextAccentInsensitive(customerTable.city, searchPattern),
              // "Anna Romano": nome e cognome stanno in colonne diverse, nessun ramo sopra li vede insieme.
              ...(wordsCondition ? [wordsCondition] : []),
          ]
        : [];
    const whereClause = and(
        searchConditions.length > 0 ? or(...searchConditions) : undefined,
        kind ? eq(customerTable.kind, kind) : undefined
    );
    // Per l'azienda il nome da ordinare è la ragione sociale, per il privato il nome: così le due
    // specie stanno in un solo elenco alfabetico.
    const nameSortKey = sql`coalesce(${customerTable.companyName}, ${customerTable.firstName})`;
    const orderByClause =
        sortBy === "name"
            ? sortOrder === "asc"
                ? [asc(nameSortKey), asc(customerTable.lastName)]
                : [desc(nameSortKey), desc(customerTable.lastName)]
            : [sortOrder === "asc" ? asc(customerTable.created_at) : desc(customerTable.created_at)];
    const baseQuery = db
        .select()
        .from(customerTable)
        .where(whereClause)
        .orderBy(...orderByClause);

    if (page == null || pageSize == null) {
        return takeUnpaginated(baseQuery, "customers", unpaginatedLimit);
    }

    const [items, totalCountRows] = await Promise.all([
        baseQuery.limit(pageSize).offset((page - 1) * pageSize),
        db
            .select({ total: sql<number>`count(*)` })
            .from(customerTable)
            .where(whereClause),
    ]);

    return {
        items,
        totalItems: Number(totalCountRows[0]?.total ?? 0),
    };
};

export const getCustomerById = (id: number) => db.select().from(customerTable).where(eq(customerTable.id, id));

export const createCustomer = (data: NewCustomer) => db.insert(customerTable).values(data).returning();

export const updateCustomerById = (id: number, data: UpdateCustomer) =>
    db.update(customerTable).set(data).where(eq(customerTable.id, id)).returning();

export const deleteCustomerById = (id: number) => db.delete(customerTable).where(eq(customerTable.id, id)).returning();
