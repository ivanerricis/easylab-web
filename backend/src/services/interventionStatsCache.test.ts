import express from "express";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../db/queries/intervention", () => ({ getInterventionStats: vi.fn() }));

import { getInterventionStats } from "../db/queries/intervention";
import {
    clearInterventionStats,
    clearInterventionStatsOnWrite,
    getCachedInterventionStats,
} from "./interventionStatsCache";

const stats = (scheduledCount: number) => ({ scheduledCount }) as never;

describe("getCachedInterventionStats", () => {
    beforeEach(() => {
        vi.mocked(getInterventionStats).mockReset();
        clearInterventionStats();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("entro la scadenza riusa il risultato", async () => {
        vi.mocked(getInterventionStats).mockResolvedValueOnce(stats(1)).mockResolvedValueOnce(stats(2));

        expect(await getCachedInterventionStats("2026-12", "Europe/Rome")).toEqual({ scheduledCount: 1 });
        expect(await getCachedInterventionStats("2026-12", "Europe/Rome")).toEqual({ scheduledCount: 1 });
        expect(getInterventionStats).toHaveBeenCalledTimes(1);
    });

    it("dopo la scadenza rilegge il database", async () => {
        vi.useFakeTimers({ toFake: ["Date"] });
        vi.mocked(getInterventionStats).mockResolvedValueOnce(stats(1)).mockResolvedValueOnce(stats(2));

        await getCachedInterventionStats(undefined, "Europe/Rome");
        vi.setSystemTime(Date.now() + 6_000);

        expect(await getCachedInterventionStats(undefined, "Europe/Rome")).toEqual({ scheduledCount: 2 });
    });

    it("le richieste contemporanee condividono una sola query", async () => {
        vi.mocked(getInterventionStats).mockResolvedValue(stats(1));

        await Promise.all(Array.from({ length: 50 }, () => getCachedInterventionStats(undefined, "Europe/Rome")));

        expect(getInterventionStats).toHaveBeenCalledTimes(1);
    });

    it("mesi e fusi diversi non si mescolano", async () => {
        vi.mocked(getInterventionStats).mockResolvedValue(stats(1));

        await getCachedInterventionStats("2026-11", "Europe/Rome");
        await getCachedInterventionStats("2026-12", "Europe/Rome");
        await getCachedInterventionStats("2026-12", "America/New_York");

        expect(getInterventionStats).toHaveBeenCalledTimes(3);
    });

    it("un errore non resta in cache", async () => {
        vi.mocked(getInterventionStats).mockRejectedValueOnce(new Error("db giù")).mockResolvedValueOnce(stats(3));

        await expect(getCachedInterventionStats(undefined, "Europe/Rome")).rejects.toThrow("db giù");
        expect(await getCachedInterventionStats(undefined, "Europe/Rome")).toEqual({ scheduledCount: 3 });
    });

    it("una lettura partita prima di una scrittura non resta in cache", async () => {
        let resolveOld!: (value: never) => void;
        vi.mocked(getInterventionStats)
            .mockReturnValueOnce(new Promise((resolve) => (resolveOld = resolve)))
            .mockResolvedValueOnce(stats(2));

        const old = getCachedInterventionStats(undefined, "Europe/Rome");
        clearInterventionStats();
        resolveOld(stats(1));

        expect(await old).toEqual({ scheduledCount: 1 });
        expect(await getCachedInterventionStats(undefined, "Europe/Rome")).toEqual({ scheduledCount: 2 });
    });
});

describe("clearInterventionStatsOnWrite", () => {
    const buildApp = () => {
        const app = express();
        app.use(clearInterventionStatsOnWrite);
        app.get("/stats", async (_req, res) => {
            res.json(await getCachedInterventionStats(undefined, "Europe/Rome"));
        });
        app.post("/write", (_req, res) => {
            res.status(204).end();
        });
        return app;
    };

    beforeEach(() => {
        vi.mocked(getInterventionStats).mockReset();
        clearInterventionStats();
    });

    it("una scrittura svuota la cache, una lettura no", async () => {
        vi.mocked(getInterventionStats)
            .mockResolvedValueOnce(stats(1))
            .mockResolvedValueOnce(stats(2))
            .mockResolvedValueOnce(stats(3));
        const app = buildApp();

        expect((await request(app).get("/stats")).body).toEqual({ scheduledCount: 1 });
        expect((await request(app).get("/stats")).body).toEqual({ scheduledCount: 1 });
        await request(app).post("/write");
        expect((await request(app).get("/stats")).body).toEqual({ scheduledCount: 2 });
    });
});
