import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

// Il modulo delle query è mockato: questo test copre routing, validazione e forma delle risposte.
// Query e vincoli veri stanno in `db/queries/purchase.db.test.ts`.
vi.mock("../db/queries/purchase", () => ({
    purchaseSortColumns: ["material", "quantity", "customer", "createdAt", "removedAt"],
    listPurchases: vi.fn(),
    getPurchaseById: vi.fn(),
    createPurchase: vi.fn(),
    updatePurchaseById: vi.fn(),
    deletePurchaseById: vi.fn(),
    removePurchases: vi.fn(),
    restorePurchases: vi.fn(),
}));

import {
    createPurchase,
    deletePurchaseById,
    listPurchases,
    removePurchases,
    restorePurchases,
    updatePurchaseById,
} from "../db/queries/purchase";
import purchasesRouter from "./purchases";
import { errorHandler } from "../middleware/errorHandler";
import { ApiError } from "../services/apiError";

const buildApp = () => {
    const app = express();
    app.use(express.json());
    // Fa le veci di `requireAuth`, che in app.ts sta davanti a tutte le rotte.
    app.use((req, _res, next) => {
        req.user = { id: 7, username: "Ivan" } as never;
        next();
    });
    app.use("/api/purchases", purchasesRouter);
    app.use(errorHandler);
    return app;
};

const item = { id: 5, material: "Toner", quantity: 1, note: null, customerId: null, removedAt: null };

describe("purchases router", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("la lista inoltra vista, ricerca e ordinamento", async () => {
        vi.mocked(listPurchases).mockResolvedValue([item] as never);

        const response = await request(buildApp()).get(
            "/api/purchases?view=history&search=toner&sortBy=material&sortOrder=asc"
        );

        expect(response.status).toBe(200);
        expect(listPurchases).toHaveBeenCalledWith(
            expect.objectContaining({ view: "history", search: "toner", sortBy: "material", sortOrder: "asc" })
        );
    });

    it("la lista paginata calcola totalPages", async () => {
        vi.mocked(listPurchases).mockResolvedValue({ items: [item], totalItems: 25 } as never);

        const response = await request(buildApp()).get("/api/purchases?page=2&pageSize=10");

        expect(response.body).toMatchObject({ totalItems: 25, page: 2, pageSize: 10, totalPages: 3 });
    });

    it.each([
        ["una vista sconosciuta", "view=tutte"],
        ["un ordinamento sconosciuto", "sortBy=password"],
    ])("la lista rifiuta %s", async (_label, query) => {
        expect((await request(buildApp()).get(`/api/purchases?${query}`)).status).toBe(400);
    });

    it("crea con quantità 1 di serie e salva chi l'ha aggiunta (utente della sessione)", async () => {
        vi.mocked(createPurchase).mockResolvedValue([item] as never);

        const response = await request(buildApp()).post("/api/purchases").send({ material: "  Toner  " });

        expect(response.status).toBe(201);
        expect(createPurchase).toHaveBeenCalledWith(
            { material: "Toner", quantity: 1, note: null, customerId: null },
            7
        );
    });

    it("crea con cliente, note e quantità; le note vuote diventano null", async () => {
        vi.mocked(createPurchase).mockResolvedValue([item] as never);

        await request(buildApp())
            .post("/api/purchases")
            .send({ material: "Cavo", quantity: 3, note: "", customerId: 4 });

        expect(createPurchase).toHaveBeenCalledWith({ material: "Cavo", quantity: 3, note: null, customerId: 4 }, 7);
    });

    it.each([
        ["senza materiale", {}],
        ["con materiale vuoto", { material: "   " }],
        ["con quantità zero", { material: "X", quantity: 0 }],
        ["con quantità decimale", { material: "X", quantity: 1.5 }],
        ["con un campo sconosciuto", { material: "X", removedAt: "2026-01-01" }],
    ])("rifiuta la creazione %s", async (_label, body) => {
        const response = await request(buildApp()).post("/api/purchases").send(body);

        expect(response.status).toBe(400);
        expect(createPurchase).not.toHaveBeenCalled();
    });

    it("la modifica tocca solo i campi inviati", async () => {
        vi.mocked(updatePurchaseById).mockResolvedValue([item] as never);

        const response = await request(buildApp()).put("/api/purchases/5").send({ quantity: 4 });

        expect(response.status).toBe(200);
        expect(updatePurchaseById).toHaveBeenCalledWith(5, { quantity: 4 });
    });

    it("la modifica può togliere cliente e note", async () => {
        vi.mocked(updatePurchaseById).mockResolvedValue([item] as never);

        await request(buildApp()).put("/api/purchases/5").send({ customerId: null, note: "" });

        expect(updatePurchaseById).toHaveBeenCalledWith(5, { customerId: null, note: null });
    });

    it("la modifica senza campi è rifiutata e una voce inesistente dà 404", async () => {
        expect((await request(buildApp()).put("/api/purchases/5").send({})).status).toBe(400);

        vi.mocked(updatePurchaseById).mockResolvedValue([]);
        expect((await request(buildApp()).put("/api/purchases/5").send({ quantity: 2 })).status).toBe(404);
    });

    it("«remove» toglie dalla lista a nome dell'utente e restituisce gli id cambiati", async () => {
        vi.mocked(removePurchases).mockResolvedValue([1, 2]);

        const response = await request(buildApp())
            .post("/api/purchases/remove")
            .send({ ids: [1, 2, 2, 3] });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ ids: [1, 2] });
        expect(removePurchases).toHaveBeenCalledWith([1, 2, 3], 7);
    });

    it("«restore» rimette in lista", async () => {
        vi.mocked(restorePurchases).mockResolvedValue([1]);

        const response = await request(buildApp())
            .post("/api/purchases/restore")
            .send({ ids: [1] });

        expect(response.body).toEqual({ ids: [1] });
        expect(restorePurchases).toHaveBeenCalledWith([1]);
    });

    it.each([
        ["un elenco vuoto", { ids: [] }],
        ["troppi id", { ids: Array.from({ length: 201 }, (_, index) => index + 1) }],
        ["un id non valido", { ids: [0] }],
        ["senza ids", {}],
    ])("«remove» e «restore» rifiutano %s", async (_label, body) => {
        expect((await request(buildApp()).post("/api/purchases/remove").send(body)).status).toBe(400);
        expect((await request(buildApp()).post("/api/purchases/restore").send(body)).status).toBe(400);
        expect(removePurchases).not.toHaveBeenCalled();
        expect(restorePurchases).not.toHaveBeenCalled();
    });

    it("l'eliminazione definitiva di una voce ancora in lista risponde 409", async () => {
        vi.mocked(deletePurchaseById).mockRejectedValue(new ApiError("ancora in lista", 409));

        const response = await request(buildApp()).delete("/api/purchases/5");

        expect(response.status).toBe(409);
        expect(response.body.message).toContain("ancora in lista");
    });

    it("elimina dallo storico, e una voce inesistente dà 404", async () => {
        vi.mocked(deletePurchaseById).mockResolvedValueOnce([item] as never);
        expect((await request(buildApp()).delete("/api/purchases/5")).status).toBe(200);

        vi.mocked(deletePurchaseById).mockResolvedValueOnce([]);
        expect((await request(buildApp()).delete("/api/purchases/5")).status).toBe(404);
    });
});
