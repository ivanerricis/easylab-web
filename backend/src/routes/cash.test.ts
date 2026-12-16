import { beforeEach, describe, expect, it, vi } from "vitest";
import express from "express";
import request from "supertest";

// Il modulo delle query è mockato: questo test copre routing, validazione e forma delle risposte.
// Query e vincoli veri stanno in `db/queries/cashMovement.db.test.ts`.
vi.mock("../db/queries/cashMovement", () => ({
    listCashMovements: vi.fn(),
    getCashMovementById: vi.fn(),
    getCashSummary: vi.fn(),
    findMissingInterventionIds: vi.fn(),
    createManualCashMovement: vi.fn(),
    updateManualCashMovement: vi.fn(),
    deleteManualCashMovement: vi.fn(),
}));

vi.mock("../services/pdf/pdfPool", () => vi.importActual("../test/inlinePdfPool"));
vi.mock("../services/cashPdf", () => ({ createCashPdfBuffer: vi.fn() }));

vi.mock("../config/lab", () => ({
    getLabConfig: vi.fn(),
    getAppTimeZone: vi.fn(async () => "Europe/Rome"),
}));

// Il limite dei resoconti sta in `summaryPrint.ts`, che trascina i PDF di report e interventi.
vi.mock("./summaryPrint", () => ({
    summaryRowLimit: { maxRows: 2000, onOverflow: "reject", tooLargeMessage: "troppo" },
}));

import {
    createManualCashMovement,
    deleteManualCashMovement,
    findMissingInterventionIds,
    getCashSummary,
    listCashMovements,
    updateManualCashMovement,
} from "../db/queries/cashMovement";
import { createCashPdfBuffer } from "../services/cashPdf";
import { getLabConfig } from "../config/lab";
import { errorHandler } from "../middleware/errorHandler";
import { ApiError } from "../services/apiError";
import cashRouter from "./cash";

const buildApp = () => {
    const app = express();
    app.use(express.json());
    // Fa le veci di `requireAuth`, che in app.ts sta davanti a tutte le rotte.
    app.use((req, _res, next) => {
        req.user = { id: 7, username: "Ivan" } as never;
        next();
    });
    app.use("/api/cash", cashRouter);
    app.use(errorHandler);
    return app;
};

const item = {
    id: 5,
    kind: "deposit",
    amount: 30.5,
    occurredAt: new Date("2026-03-10T09:00:00Z"),
    reason: "Fondo cassa",
    interventionId: null,
    customer: null,
    description: null,
    createdBy: "Ivan",
    balance: 30.5,
};

describe("cash router", () => {
    beforeEach(() => {
        vi.resetAllMocks();
    });

    it("la lista inoltra filtri, periodo e fuso, e calcola totalPages", async () => {
        vi.mocked(listCashMovements).mockResolvedValue({ items: [item], totalItems: 25 } as never);

        const response = await request(buildApp()).get(
            "/api/cash?page=2&pageSize=10&search=resto&sortOrder=asc&kind=withdrawal&dateFrom=2026-03-01&dateTo=2026-03-31"
        );

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ totalItems: 25, page: 2, pageSize: 10, totalPages: 3 });
        expect(response.body.items[0]).toMatchObject({ id: 5, amount: 30.5, occurredAt: "2026-03-10T09:00:00.000Z" });
        expect(listCashMovements).toHaveBeenCalledWith(
            expect.objectContaining({
                page: 2,
                pageSize: 10,
                search: "resto",
                sortOrder: "asc",
                kind: "withdrawal",
                dateFrom: "2026-03-01",
                dateTo: "2026-03-31",
                timeZone: "Europe/Rome",
            })
        );
    });

    it.each([
        ["un tipo sconosciuto", "kind=regalo"],
        ["una data non valida", "dateFrom=1-3-2026"],
        ["un ordine sconosciuto", "sortOrder=sideways"],
    ])("la lista rifiuta %s", async (_label, query) => {
        expect((await request(buildApp()).get(`/api/cash?${query}`)).status).toBe(400);
        expect(listCashMovements).not.toHaveBeenCalled();
    });

    it("il riepilogo passa periodo e fuso (e non è scambiato per un id)", async () => {
        const summary = { balance: 10, openingBalance: 0, closingBalance: 10, totals: {} };
        vi.mocked(getCashSummary).mockResolvedValue(summary as never);

        const response = await request(buildApp()).get("/api/cash/summary?dateFrom=2026-03-01&dateTo=2026-03-31");

        expect(response.status).toBe(200);
        expect(response.body).toEqual(summary);
        expect(getCashSummary).toHaveBeenCalledWith({
            dateFrom: "2026-03-01",
            dateTo: "2026-03-31",
            timeZone: "Europe/Rome",
        });
    });

    it("intervention-refs elenca i numeri mancanti", async () => {
        vi.mocked(findMissingInterventionIds).mockResolvedValue([2]);

        const response = await request(buildApp()).get("/api/cash/intervention-refs?ids=1,2,3");

        expect(response.body).toEqual({ missing: [2] });
        expect(findMissingInterventionIds).toHaveBeenCalledWith([1, 2, 3]);
    });

    it("intervention-refs rifiuta elenchi non numerici o oltre 50 numeri", async () => {
        const tooMany = Array.from({ length: 51 }, (_, index) => index + 1).join(",");

        expect((await request(buildApp()).get("/api/cash/intervention-refs?ids=1,abc")).status).toBe(400);
        expect((await request(buildApp()).get(`/api/cash/intervention-refs?ids=${tooMany}`)).status).toBe(400);
    });

    it("crea un'aggiunta in centesimi, con la motivazione ripulita, a nome dell'utente", async () => {
        vi.mocked(createManualCashMovement).mockResolvedValue([item] as never);

        const response = await request(buildApp())
            .post("/api/cash")
            .send({ kind: "deposit", amount: 30.5, reason: "  Fondo cassa  " });

        expect(response.status).toBe(201);
        expect(createManualCashMovement).toHaveBeenCalledWith(
            { kind: "deposit", amountCents: 3050, reason: "Fondo cassa" },
            7
        );
    });

    it("crea con data e ora", async () => {
        vi.mocked(createManualCashMovement).mockResolvedValue([item] as never);

        await request(buildApp())
            .post("/api/cash")
            .send({ kind: "withdrawal", amount: 12, reason: "Spesa", occurredAt: "2026-03-10T09:00:00.000Z" });

        expect(createManualCashMovement).toHaveBeenCalledWith(
            { kind: "withdrawal", amountCents: 1200, reason: "Spesa", occurredAt: new Date("2026-03-10T09:00:00Z") },
            7
        );
    });

    it.each([
        ["senza motivazione", { kind: "deposit", amount: 5 }],
        ["con la motivazione di soli spazi", { kind: "deposit", amount: 5, reason: "   " }],
        ["con la motivazione oltre 1000 caratteri", { kind: "deposit", amount: 5, reason: "x".repeat(1001) }],
        ["con importo zero", { kind: "deposit", amount: 0, reason: "X" }],
        ["con importo negativo", { kind: "deposit", amount: -1, reason: "X" }],
        ["con tre decimali", { kind: "deposit", amount: 1.005, reason: "X" }],
        ["con importo testuale", { kind: "deposit", amount: "5", reason: "X" }],
        ["con un tipo automatico", { kind: "intervention", amount: 5, reason: "X" }],
        ["con una data non valida", { kind: "deposit", amount: 5, reason: "X", occurredAt: "ieri" }],
        ["con un campo sconosciuto", { kind: "deposit", amount: 5, reason: "X", interventionId: 1 }],
    ])("rifiuta la creazione %s", async (_label, body) => {
        const response = await request(buildApp()).post("/api/cash").send(body);

        expect(response.status).toBe(400);
        expect(createManualCashMovement).not.toHaveBeenCalled();
    });

    it("gli importi con due decimali non perdono un centesimo (19,99 e 0,29)", async () => {
        vi.mocked(createManualCashMovement).mockResolvedValue([item] as never);

        await request(buildApp()).post("/api/cash").send({ kind: "deposit", amount: 19.99, reason: "X" });
        await request(buildApp()).post("/api/cash").send({ kind: "deposit", amount: 0.29, reason: "X" });

        expect(vi.mocked(createManualCashMovement).mock.calls.map(([data]) => data.amountCents)).toEqual([1999, 29]);
    });

    it("gli errori italiani della query arrivano al client con il loro stato", async () => {
        vi.mocked(createManualCashMovement).mockRejectedValue(new ApiError("L'intervento #9 non esiste.", 400));

        const response = await request(buildApp()).post("/api/cash").send({ kind: "deposit", amount: 5, reason: "#9" });

        expect(response.status).toBe(400);
        expect(response.body).toEqual({ message: "L'intervento #9 non esiste." });
    });

    it("la modifica tocca solo i campi inviati", async () => {
        vi.mocked(updateManualCashMovement).mockResolvedValue([item] as never);

        const response = await request(buildApp()).put("/api/cash/5").send({ amount: 12.5, kind: "withdrawal" });

        expect(response.status).toBe(200);
        expect(updateManualCashMovement).toHaveBeenCalledWith(5, { kind: "withdrawal", amountCents: 1250 });
    });

    it("la modifica senza campi è rifiutata, un movimento inesistente dà 404, un automatico 409", async () => {
        expect((await request(buildApp()).put("/api/cash/5").send({})).status).toBe(400);

        vi.mocked(updateManualCashMovement).mockResolvedValue([]);
        expect((await request(buildApp()).put("/api/cash/5").send({ reason: "X" })).status).toBe(404);

        vi.mocked(updateManualCashMovement).mockRejectedValue(
            new ApiError("Questo movimento si modifica dall'intervento", 409)
        );
        const conflict = await request(buildApp()).put("/api/cash/5").send({ reason: "X" });

        expect(conflict.status).toBe(409);
        expect(conflict.body.message).toBe("Questo movimento si modifica dall'intervento");
    });

    it("elimina e risponde 404 se non esiste, 409 se è automatico", async () => {
        vi.mocked(deleteManualCashMovement).mockResolvedValueOnce([item] as never);
        expect((await request(buildApp()).delete("/api/cash/5")).status).toBe(200);

        vi.mocked(deleteManualCashMovement).mockResolvedValueOnce([]);
        expect((await request(buildApp()).delete("/api/cash/5")).status).toBe(404);

        vi.mocked(deleteManualCashMovement).mockRejectedValueOnce(
            new ApiError("Questo movimento si modifica dall'intervento", 409)
        );
        expect((await request(buildApp()).delete("/api/cash/5")).status).toBe(409);
    });

    describe("GET /print", () => {
        const lab = {
            labName: "Laboratorio Rossi",
            labEmail: "info@rossi.it",
            labAddress: "Via Roma 1",
            labPhone: "0123456789",
            timeZone: "Europe/Rome",
        };
        const summary = {
            balance: 90,
            openingBalance: 10,
            closingBalance: 90,
            totals: {
                intervention: { amount: 60, count: 1 },
                deposit: { amount: 40, count: 1 },
                withdrawal: { amount: 20, count: 1 },
            },
        };

        it("risponde con il PDF in linea e prepara le righe in ordine cronologico", async () => {
            vi.mocked(getLabConfig).mockResolvedValue(lab);
            vi.mocked(getCashSummary).mockResolvedValue(summary as never);
            vi.mocked(listCashMovements).mockResolvedValue([
                {
                    ...item,
                    id: 1,
                    kind: "intervention",
                    amount: 60,
                    reason: null,
                    interventionId: 12,
                    customer: "Anna Neri",
                    description: "iPhone - Schermo rotto",
                    balance: 70,
                },
                { ...item, id: 2, kind: "withdrawal", amount: 20, reason: "Spesa #12", balance: 50 },
            ] as never);
            vi.mocked(createCashPdfBuffer).mockResolvedValue(Buffer.from("pdf-bytes") as never);

            const response = await request(buildApp()).get("/api/cash/print?dateFrom=2026-03-01&dateTo=2026-03-31");

            expect(response.status).toBe(200);
            expect(response.headers["content-type"]).toContain("application/pdf");
            expect(response.headers["content-disposition"]).toContain("inline");
            expect(listCashMovements).toHaveBeenCalledWith(
                expect.objectContaining({ sortOrder: "asc", dateFrom: "2026-03-01", dateTo: "2026-03-31" })
            );

            const [data] = vi.mocked(createCashPdfBuffer).mock.calls[0];

            expect(data).toMatchObject({
                labName: "Laboratorio Rossi",
                openingBalance: 10,
                closingBalance: 90,
                rangeLabel: expect.stringContaining("Dal"),
            });
            expect(data.rows).toEqual([
                expect.objectContaining({
                    kindLabel: "Intervento",
                    text: "Intervento #12 Anna Neri – iPhone - Schermo rotto",
                    income: 60,
                    expense: null,
                    balance: 70,
                }),
                expect.objectContaining({
                    kindLabel: "Prelievo",
                    text: "Spesa #12",
                    createdBy: "Ivan",
                    income: null,
                    expense: 20,
                    balance: 50,
                }),
            ]);
        });

        it("rifiuta un periodo scritto male", async () => {
            expect((await request(buildApp()).get("/api/cash/print?dateFrom=marzo")).status).toBe(400);
        });
    });
});
