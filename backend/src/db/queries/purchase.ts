import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../index";
import { customerTable, purchaseItemTable, userTable } from "../schema";
import { ApiError } from "../../services/apiError";
import { customerName } from "./personName";
import { takeUnpaginated } from "./pagination";
import { containsText, matchesAllWords, parseIdSearch } from "./search";

export type PurchaseView = "active" | "history";

export const purchaseSortColumns = ["material", "quantity", "customer", "createdAt", "removedAt"] as const;

type ListPurchasesParams = {
    page?: number;
    pageSize?: number;
    search?: string;
    sortBy?: string;
    sortOrder?: "asc" | "desc";
    view?: PurchaseView;
};

const createdByUser = alias(userTable, "created_by_user");
const removedByUser = alias(userTable, "removed_by_user");

const customerNameExpr = customerName();

/** La riga come la vede la lista: con il nome del cliente e gli username di chi l'ha aggiunta e tolta. */
const selectPurchases = () =>
    db
        .select({
            id: purchaseItemTable.id,
            material: purchaseItemTable.material,
            quantity: purchaseItemTable.quantity,
            note: purchaseItemTable.note,
            customerId: purchaseItemTable.customerId,
            customer: customerNameExpr,
            createdByUserId: purchaseItemTable.createdByUserId,
            createdBy: createdByUser.username,
            removedAt: purchaseItemTable.removedAt,
            removedByUserId: purchaseItemTable.removedByUserId,
            removedBy: removedByUser.username,
            created_at: purchaseItemTable.created_at,
            updated_at: purchaseItemTable.updated_at,
        })
        .from(purchaseItemTable)
        .leftJoin(customerTable, eq(customerTable.id, purchaseItemTable.customerId))
        .leftJoin(createdByUser, eq(createdByUser.id, purchaseItemTable.createdByUserId))
        .leftJoin(removedByUser, eq(removedByUser.id, purchaseItemTable.removedByUserId));

export const listPurchases = async ({
    page,
    pageSize,
    search,
    sortBy,
    sortOrder,
    view = "active",
}: ListPurchasesParams) => {
    const trimmedSearch = search?.trim();
    const pattern = `%${trimmedSearch ?? ""}%`;
    const idSearch = trimmedSearch ? parseIdSearch(trimmedSearch) : null;
    const searchCondition = trimmedSearch
        ? or(
              idSearch != null ? eq(purchaseItemTable.id, idSearch) : undefined,
              containsText(purchaseItemTable.material, pattern),
              containsText(purchaseItemTable.note, pattern),
              containsText(customerTable.firstName, pattern),
              containsText(customerTable.lastName, pattern),
              containsText(customerTable.companyName, pattern),
              // "Mario Rossi" trova nome + cognome del cliente, come nelle altre liste.
              matchesAllWords(
                  [customerTable.companyName, customerTable.firstName, customerTable.lastName],
                  trimmedSearch
              )
          )
        : undefined;
    const conditions = [
        view === "history" ? isNotNull(purchaseItemTable.removedAt) : isNull(purchaseItemTable.removedAt),
        searchCondition,
    ].filter((condition): condition is SQL => condition != null);
    const whereClause = and(...conditions);

    // Di serie: l'ultima aggiunta in cima (la riga veloce aggiunge sopra), nello storico l'ultima tolta.
    const direction = sortOrder === "asc" ? asc : desc;
    const defaultKey = view === "history" ? "removedAt" : "createdAt";
    const key = (purchaseSortColumns as readonly string[]).includes(sortBy ?? "") ? sortBy : defaultKey;
    const sortExpr =
        key === "material"
            ? sql`lower(${purchaseItemTable.material})`
            : key === "quantity"
              ? purchaseItemTable.quantity
              : key === "customer"
                ? customerNameExpr
                : key === "removedAt"
                  ? purchaseItemTable.removedAt
                  : purchaseItemTable.created_at;
    // L'id come ultimo criterio: date uguali (aggiunte in blocco) non devono ripetere o saltare righe.
    const orderBy = [direction(sortExpr), direction(purchaseItemTable.id)];
    const baseQuery = selectPurchases()
        .where(whereClause)
        .orderBy(...orderBy);

    if (page == null || pageSize == null) {
        return takeUnpaginated(baseQuery, "purchase items");
    }

    const [items, totalCountRows] = await Promise.all([
        baseQuery.limit(pageSize).offset((page - 1) * pageSize),
        db
            .select({ total: sql<number>`count(*)` })
            .from(purchaseItemTable)
            .leftJoin(customerTable, eq(customerTable.id, purchaseItemTable.customerId))
            .where(whereClause),
    ]);

    return { items, totalItems: Number(totalCountRows[0]?.total ?? 0) };
};

export const getPurchaseById = (id: number) => selectPurchases().where(eq(purchaseItemTable.id, id));

type NewPurchase = {
    material: string;
    quantity: number;
    note: string | null;
    customerId: number | null;
};

type UpdatePurchase = Partial<NewPurchase>;

// Create e update rileggono la riga con la stessa forma della lista (cliente e username già
// risolti): costa una query in più, ma la risposta non cambia forma a seconda della rotta.
export const createPurchase = async (data: NewPurchase, createdByUserId: number) => {
    const [created] = await db
        .insert(purchaseItemTable)
        .values({ ...data, createdByUserId })
        .returning({ id: purchaseItemTable.id });

    return getPurchaseById(created.id);
};

export const updatePurchaseById = async (id: number, data: UpdatePurchase) => {
    const updated = await db
        .update(purchaseItemTable)
        .set(data)
        .where(eq(purchaseItemTable.id, id))
        .returning({ id: purchaseItemTable.id });

    return updated.length === 0 ? [] : getPurchaseById(id);
};

/** Toglie dalla lista: le voci restano nello storico. Restituisce gli id davvero cambiati (non già tolti). */
export const removePurchases = async (ids: number[], removedByUserId: number) => {
    const rows = await db
        .update(purchaseItemTable)
        .set({ removedAt: new Date(), removedByUserId })
        .where(and(inArray(purchaseItemTable.id, ids), isNull(purchaseItemTable.removedAt)))
        .returning({ id: purchaseItemTable.id });

    return rows.map((row) => row.id);
};

/** Rimette in lista voci dello storico. Restituisce gli id davvero cambiati. */
export const restorePurchases = async (ids: number[]) => {
    const rows = await db
        .update(purchaseItemTable)
        .set({ removedAt: null, removedByUserId: null })
        .where(and(inArray(purchaseItemTable.id, ids), isNotNull(purchaseItemTable.removedAt)))
        .returning({ id: purchaseItemTable.id });

    return rows.map((row) => row.id);
};

/**
 * Cancella davvero una voce, ma solo dallo storico: una voce ancora in lista si toglie prima.
 * Restituisce `[]` se non esiste.
 */
export const deletePurchaseById = async (id: number) => {
    // Prima la riga con la forma della lista (dopo la cancellazione non c'è più), poi la
    // cancellazione condizionata allo storico: se nel frattempo è tornata in lista non si cancella.
    const existing = await getPurchaseById(id);

    if (existing.length === 0) {
        return [];
    }

    if (existing[0].removedAt == null) {
        throw new ApiError("La voce è ancora in lista: toglila prima, poi eliminala dallo storico", 409);
    }

    const deleted = await db
        .delete(purchaseItemTable)
        .where(and(eq(purchaseItemTable.id, id), isNotNull(purchaseItemTable.removedAt)))
        .returning({ id: purchaseItemTable.id });

    return deleted.length > 0 ? existing : [];
};

/** Cancella le voci tolte prima di `before`: la pulizia automatica dello storico. Restituisce quante. */
export const deletePurchasesRemovedBefore = async (before: Date) => {
    const deleted = await db
        .delete(purchaseItemTable)
        .where(and(isNotNull(purchaseItemTable.removedAt), lt(purchaseItemTable.removedAt, before)))
        .returning({ id: purchaseItemTable.id });

    return deleted.length;
};
