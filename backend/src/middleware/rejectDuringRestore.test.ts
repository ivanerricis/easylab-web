import express from "express";
import request from "supertest";
import { afterEach, describe, expect, it } from "vitest";
import { beginRestore, endRestore } from "../services/backupLock";
import { rejectDuringRestore } from "./rejectDuringRestore";

const buildApp = () => {
    const app = express();
    app.use("/api", rejectDuringRestore);
    app.get("/api/notifications", (_req, res) => {
        res.json([]);
    });
    return app;
};

describe("rejectDuringRestore", () => {
    afterEach(() => {
        endRestore();
    });

    it("lascia passare le richieste quando non c'è un ripristino", async () => {
        const response = await request(buildApp()).get("/api/notifications");

        expect(response.status).toBe(200);
    });

    it("durante un ripristino risponde 503 senza arrivare alla rotta", async () => {
        beginRestore();

        const response = await request(buildApp()).get("/api/notifications");

        expect(response.status).toBe(503);
        expect(response.headers["retry-after"]).toBe("5");
        expect(response.body.message).toMatch(/Ripristino del database in corso/);
    });
});
