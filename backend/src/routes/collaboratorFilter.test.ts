import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

/**
 * I filtri per collaboratore, cliente e tecnico sulla rotta di lista degli interventi (dalla 0066
 * anche i laboratori, che prima erano i report).
 *
 * Le schede ci si appoggiano per intero: senza, si portavano in pagina le prime
 * `unpaginatedMaxRows` righe della tabella e le filtravano nel browser, mostrandone quindi solo
 * una parte e senza dirlo. Il rischio, se il parametro sparisse dallo schema di query, è
 * proprio quello: la validazione scarta i parametri sconosciuti, la lista risponde 200 e
 * torna gli interventi di tutti.
 */
vi.mock("../db/queries/intervention", () => ({
    listInterventions: vi.fn(),
    getInterventionById: vi.fn(),
    createIntervention: vi.fn(),
    updateInterventionById: vi.fn(),
    deleteInterventionById: vi.fn(),
    getInterventionStats: vi.fn(),
}));

// Le rotte di lista leggono il fuso del laboratorio: qui basta un valore fisso.
vi.mock("../config/lab", () => ({
    getLabConfig: vi.fn(),
    getAppTimeZone: vi.fn(async () => "Europe/Rome"),
}));

import { listInterventions } from "../db/queries/intervention";
import interventionsRouter from "./interventions";
import { errorHandler } from "../middleware/errorHandler";

const buildApp = () => {
    const app = express();
    app.use(express.json());
    // Fa le veci di `requireAuth` (app.ts): le rotte di scrittura passano l'utente alla cassa.
    app.use((req, _res, next) => {
        req.user = { id: 7, username: "Ivan" } as never;
        next();
    });
    app.use("/api/interventions", interventionsRouter);
    app.use(errorHandler);
    return app;
};

describe("filtro per collaboratore sulla lista", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("inoltra collaboratorId alla query degli interventi", async () => {
        vi.mocked(listInterventions).mockResolvedValue({ items: [], totalItems: 0 } as never);

        const response = await request(buildApp()).get("/api/interventions?page=1&pageSize=10&collaboratorId=7");

        expect(response.status).toBe(200);
        expect(vi.mocked(listInterventions).mock.calls[0][0]).toMatchObject({ collaboratorId: 7 });
    });

    it("rifiuta un collaboratorId che non è un id", async () => {
        vi.mocked(listInterventions).mockResolvedValue({ items: [], totalItems: 0 } as never);

        const response = await request(buildApp()).get("/api/interventions?page=1&pageSize=10&collaboratorId=0");

        expect(response.status).toBe(400);
        expect(listInterventions).not.toHaveBeenCalled();
    });

    it("senza collaboratorId la query non ne riceve uno", async () => {
        vi.mocked(listInterventions).mockResolvedValue({ items: [], totalItems: 0 } as never);

        await request(buildApp()).get("/api/interventions?page=1&pageSize=10");

        expect(vi.mocked(listInterventions).mock.calls[0][0].collaboratorId).toBeUndefined();
    });
});

/** Gli stessi filtri per le schede del cliente e del tecnico esterno. */
describe("filtri per cliente e tecnico sulla lista", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("inoltra customerId alla query degli interventi", async () => {
        vi.mocked(listInterventions).mockResolvedValue({ items: [], totalItems: 0 } as never);

        const response = await request(buildApp()).get("/api/interventions?page=1&pageSize=10&customerId=4260");

        expect(response.status).toBe(200);
        expect(vi.mocked(listInterventions).mock.calls[0][0]).toMatchObject({ customerId: 4260 });
    });

    it("inoltra technicianId alla query degli interventi", async () => {
        vi.mocked(listInterventions).mockResolvedValue({ items: [], totalItems: 0 } as never);

        const response = await request(buildApp()).get("/api/interventions?page=1&pageSize=10&technicianId=12");

        expect(response.status).toBe(200);
        expect(vi.mocked(listInterventions).mock.calls[0][0]).toMatchObject({ technicianId: 12 });
    });

    it.each(["customerId=0", "customerId=abc", "technicianId=-1"])("rifiuta %s", async (param) => {
        vi.mocked(listInterventions).mockResolvedValue({ items: [], totalItems: 0 } as never);

        const response = await request(buildApp()).get(`/api/interventions?page=1&pageSize=10&${param}`);

        expect(response.status).toBe(400);
        expect(listInterventions).not.toHaveBeenCalled();
    });
});
