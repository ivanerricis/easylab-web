import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../index";
import { purchaseItemTable, userTable } from "../schema";
import { insertCustomer, insertPurchase, insertUser } from "../../test/db/fixtures";
import { deleteCustomerById } from "./customer";
import {
    createPurchase,
    deletePurchaseById,
    deletePurchasesRemovedBefore,
    getPurchaseById,
    listPurchases,
    removePurchases,
    restorePurchases,
    updatePurchaseById,
} from "./purchase";

const constraintOf = (error: unknown): string | undefined => {
    const candidate = error as { constraint?: string; cause?: { constraint?: string } };

    return candidate.constraint ?? candidate.cause?.constraint;
};

const violation = async (action: () => Promise<unknown>) => {
    const error = await action().then(
        () => {
            throw new Error("la scrittura doveva essere rifiutata dal database");
        },
        (caught: unknown) => caught
    );

    return constraintOf(error);
};

const list = async (params: Parameters<typeof listPurchases>[0] = {}) => (await listPurchases(params)) as unknown[];

describe("purchase_item: vincoli", () => {
    it("rifiuta una quantità nulla o negativa", async () => {
        expect(await violation(() => insertPurchase({ quantity: 0 }))).toBe("purchase_item_quantity_check");
        expect(await violation(() => insertPurchase({ quantity: -2 }))).toBe("purchase_item_quantity_check");
    });

    it("rifiuta un materiale fatto di soli spazi", async () => {
        expect(await violation(() => insertPurchase({ material: "   " }))).toBe("purchase_item_material_check");
    });

    it("rifiuta un cliente inesistente", async () => {
        expect(await violation(() => insertPurchase({ customerId: 999999 }))).toBe(
            "purchase_item_customer_id_customer_id_fk"
        );
    });

    it("un cliente con voci non si può eliminare", async () => {
        const customer = await insertCustomer();
        await insertPurchase({ customerId: customer.id });

        // Il rifiuto arriva dal controllo di `deleteCustomerById`, prima ancora della chiave esterna.
        await expect(deleteCustomerById(customer.id)).rejects.toThrow(
            "Impossibile eliminare il cliente: prima vanno eliminati i dati collegati (1 voce in «Da acquistare»)."
        );
    });

    it("eliminare l'utente non è bloccato: le voci restano e perdono solo il nome (SET NULL)", async () => {
        const author = await insertUser();
        const remover = await insertUser();
        const item = await insertPurchase({
            createdByUserId: author.id,
            removedAt: new Date(),
            removedByUserId: remover.id,
        });

        await db.delete(userTable).where(eq(userTable.id, author.id));
        await db.delete(userTable).where(eq(userTable.id, remover.id));

        const [after] = await db.select().from(purchaseItemTable).where(eq(purchaseItemTable.id, item.id));

        expect(after).toMatchObject({ createdByUserId: null, removedByUserId: null });
        expect(after.removedAt).not.toBeNull();
    });
});

describe("purchase_item: lista e storico", () => {
    it("create imposta la quantità a 1 e chi l'ha aggiunta, e la lista mostra cliente e username", async () => {
        const user = await insertUser({ username: "Ivan" });
        const customer = await insertCustomer({ firstName: "Mario", lastName: "Rossi" });

        const [created] = await createPurchase(
            { material: "Toner nero", quantity: 1, note: null, customerId: customer.id },
            user.id
        );

        expect(created).toMatchObject({
            material: "Toner nero",
            quantity: 1,
            customer: "Mario Rossi",
            createdBy: "Ivan",
            removedAt: null,
            removedBy: null,
        });
    });

    it("la vista in lista e lo storico sono disgiunti", async () => {
        const active = await insertPurchase({ material: "In lista" });
        const removed = await insertPurchase({ material: "Tolta", removedAt: new Date() });

        expect(((await list({ view: "active" })) as { id: number }[]).map((row) => row.id)).toEqual([active.id]);
        expect(((await list({ view: "history" })) as { id: number }[]).map((row) => row.id)).toEqual([removed.id]);
    });

    it("l'ultima aggiunta sta in cima, con l'id a pari merito", async () => {
        const first = await insertPurchase({ material: "A" });
        const second = await insertPurchase({ material: "B" });

        expect(((await list()) as { id: number }[]).map((row) => row.id)).toEqual([second.id, first.id]);
    });

    it("la ricerca guarda materiale, note, cliente e numero", async () => {
        const customer = await insertCustomer({ firstName: "Anna", lastName: "Romano" });
        const byMaterial = await insertPurchase({ material: "Cavo HDMI" });
        const byNote = await insertPurchase({ material: "X", note: "da prendere da Euronics" });
        const byCustomer = await insertPurchase({ material: "Y", customerId: customer.id });

        const ids = async (search: string) => ((await list({ search })) as { id: number }[]).map((row) => row.id);

        expect(await ids("hdmi")).toEqual([byMaterial.id]);
        expect(await ids("euronics")).toEqual([byNote.id]);
        expect(await ids("Anna Romano")).toEqual([byCustomer.id]);
        expect(await ids(String(byMaterial.id))).toContain(byMaterial.id);
    });

    it("paginata restituisce il totale della vista", async () => {
        await insertPurchase();
        await insertPurchase();
        await insertPurchase({ removedAt: new Date() });

        const result = (await listPurchases({ page: 1, pageSize: 1 })) as { items: unknown[]; totalItems: number };

        expect(result.items).toHaveLength(1);
        expect(result.totalItems).toBe(2);
    });

    it("ordina per materiale senza badare alle maiuscole", async () => {
        await insertPurchase({ material: "banana" });
        await insertPurchase({ material: "Arancia" });

        const rows = (await list({ sortBy: "material", sortOrder: "asc" })) as { material: string }[];

        expect(rows.map((row) => row.material)).toEqual(["Arancia", "banana"]);
    });
});

describe("purchase_item: togliere e rimettere", () => {
    it("toglie dalla lista segnando chi e quando, e rimette in lista", async () => {
        const user = await insertUser({ username: "Tommaso" });
        const item = await insertPurchase();

        expect(await removePurchases([item.id], user.id)).toEqual([item.id]);

        const [removed] = await getPurchaseById(item.id);
        expect(removed.removedAt).not.toBeNull();
        expect(removed.removedBy).toBe("Tommaso");

        expect(await restorePurchases([item.id])).toEqual([item.id]);

        const [restored] = await getPurchaseById(item.id);
        expect(restored).toMatchObject({ removedAt: null, removedBy: null });
    });

    it("toglie solo le voci ancora in lista e rimette solo quelle tolte", async () => {
        const user = await insertUser();
        const active = await insertPurchase();
        const removed = await insertPurchase({ removedAt: new Date() });

        expect(await removePurchases([active.id, removed.id], user.id)).toEqual([active.id]);
        expect((await restorePurchases([active.id, removed.id])).sort()).toEqual([active.id, removed.id].sort());
        expect(await restorePurchases([active.id])).toEqual([]);
    });

    it("la modifica non cambia lo stato di lista e rilegge la riga completa", async () => {
        const customer = await insertCustomer({ firstName: "Luca" });
        const item = await insertPurchase();

        const [updated] = await updatePurchaseById(item.id, { quantity: 4, customerId: customer.id });

        expect(updated).toMatchObject({ quantity: 4, customer: "Luca", removedAt: null });
        expect(await updatePurchaseById(999999, { quantity: 2 })).toEqual([]);
    });
});

describe("purchase_item: eliminazione definitiva", () => {
    it("cancella dallo storico e rifiuta (409) una voce ancora in lista", async () => {
        const active = await insertPurchase();
        const removed = await insertPurchase({ removedAt: new Date() });

        await expect(deletePurchaseById(active.id)).rejects.toMatchObject({ statusCode: 409 });

        const deleted = await deletePurchaseById(removed.id);
        expect(deleted).toHaveLength(1);
        expect(await getPurchaseById(removed.id)).toEqual([]);
        expect(await deletePurchaseById(removed.id)).toEqual([]);
    });
});

describe("purchase_item: pulizia automatica", () => {
    it("cancella solo le voci tolte prima della data, mai quelle in lista", async () => {
        const day = 24 * 60 * 60 * 1000;
        const now = new Date("2026-06-01T12:00:00Z");
        const old = await insertPurchase({ removedAt: new Date(now.getTime() - 100 * day) });
        const recent = await insertPurchase({ removedAt: new Date(now.getTime() - 10 * day) });
        const active = await insertPurchase();

        const removed = await deletePurchasesRemovedBefore(new Date(now.getTime() - 90 * day));

        expect(removed).toBe(1);
        expect(await getPurchaseById(old.id)).toEqual([]);
        expect(await getPurchaseById(recent.id)).toHaveLength(1);
        expect(await getPurchaseById(active.id)).toHaveLength(1);
    });
});
