import { and, asc, count, desc, eq, isNull, or, sql } from "drizzle-orm";
import { db } from "../index";
import {
    contractTable,
    customerDeviceTable,
    customerFileTable,
    customerFolderTable,
    customerTable,
    interventionTable,
    purchaseItemTable,
    type CustomerKind,
} from "../schema";
import { ApiError } from "../../services/apiError";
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
    // Spareggio: con gli omonimi una riga poteva uscire in due pagine e un'altra in nessuna.
    orderByClause.push(sortOrder === "asc" ? asc(customerTable.id) : desc(customerTable.id));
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

/** «1 intervento», «3 interventi»: le parti del messaggio quando il cliente non si può eliminare. */
const countLabel = (count: number, singular: string, plural: string) => `${count} ${count === 1 ? singular : plural}`;

/**
 * Elimina il cliente solo se non ha più niente di collegato. Il controllo è qui, e non solo nelle
 * chiavi esterne: un database a cui mancava `intervention_customer_id_customer_id_fk` (sviluppo,
 * 2026-12-11) ha lasciato eliminare due clienti con i loro interventi, che sono rimasti senza
 * cliente. Così il rifiuto non dipende dallo stato dei vincoli, e il messaggio dice tutto quello
 * che c'è da eliminare prima, non solo la prima chiave che fallisce. Il `FOR UPDATE` blocca il
 * cliente: nessun intervento nuovo può collegarsi fra il conteggio e l'eliminazione.
 */
export const deleteCustomerById = (id: number) =>
    db.transaction(async (tx) => {
        const [customer] = await tx
            .select({ id: customerTable.id })
            .from(customerTable)
            .where(eq(customerTable.id, id))
            .for("update");

        if (!customer) {
            return [];
        }

        const countOf = async (
            table:
                typeof interventionTable | typeof contractTable | typeof customerDeviceTable | typeof purchaseItemTable
        ) => {
            const [row] = await tx.select({ count: count() }).from(table).where(eq(table.customerId, id));
            return row?.count ?? 0;
        };

        const linked = [
            countLabel(await countOf(interventionTable), "intervento", "interventi"),
            countLabel(await countOf(contractTable), "contratto", "contratti"),
            countLabel(await countOf(customerDeviceTable), "dispositivo", "dispositivi"),
            countLabel(await countOf(purchaseItemTable), "voce in «Da acquistare»", "voci in «Da acquistare»"),
            countLabel(
                (
                    await tx
                        .select({ count: count() })
                        .from(customerFileTable)
                        .where(and(eq(customerFileTable.customerId, id), isNull(customerFileTable.deletedAt)))
                )[0]?.count ?? 0,
                "file",
                "file"
            ),
        ].filter((label) => !label.startsWith("0 "));

        if (linked.length > 0) {
            const list = linked.length === 1 ? linked[0] : `${linked.slice(0, -1).join(", ")} e ${linked.at(-1)}`;
            throw new ApiError(
                `Impossibile eliminare il cliente: prima vanno eliminati i dati collegati (${list}).`,
                400
            );
        }

        // Restano solo cartelle vuote e righe di file già eliminati: spariscono con il cliente. La
        // copia sul NAS di quei file eliminati resta (senza riga non la toglie più nessuno): è
        // cifrata, e il caso è raro (vedi BACKLOG).
        await tx.delete(customerFileTable).where(eq(customerFileTable.customerId, id));
        await tx.delete(customerFolderTable).where(eq(customerFolderTable.customerId, id));

        return tx.delete(customerTable).where(eq(customerTable.id, id)).returning();
    });
