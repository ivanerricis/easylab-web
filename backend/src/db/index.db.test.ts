import { errorMonitor } from "node:events";
import { sql } from "drizzle-orm";
import { Client, type PoolClient } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";
import { db, pool } from "./index";

/**
 * Il riavvio di Postgres, simulato chiudendo dal server la singola connessione (per pid, mai le
 * altre). Nessun test aggiunge un listener 'error': nasconderebbe proprio quello che manca.
 */
const terminate = async (pid: number) => {
    const admin = new Client({ connectionString: process.env.DATABASE_URL });
    await admin.connect();

    try {
        await admin.query("SELECT pg_terminate_backend($1)", [pid]);
    } finally {
        await admin.end();
    }
};

const uncaught: Error[] = [];
const onUncaught = (error: Error) => uncaught.push(error);
process.on("uncaughtExceptionMonitor", onUncaught);

afterEach(() => {
    vi.restoreAllMocks();
    uncaught.length = 0;
});

const pidQuery = "SELECT pg_backend_pid() AS pid";
const pause = () => new Promise((resolve) => setTimeout(resolve, 500));

describe("pool del database", () => {
    it("una connessione ferma nel pool che cade si registra nel log, senza abbattere il processo", async () => {
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const { rows } = await pool.query<{ pid: number }>(pidQuery);
        let dropped: unknown;
        pool.once(errorMonitor, (error) => (dropped = error));

        await terminate(rows[0].pid);
        await pause();

        expect(dropped).toBeDefined();
        expect(uncaught).toEqual([]);
        // Solo un messaggio: l'errore intero porterebbe con sé il client, password compresa.
        expect(log.mock.calls.flat().every((value) => typeof value === "string")).toBe(true);
        expect(log).toHaveBeenCalled();
        expect((await pool.query<{ pid: number }>(pidQuery)).rows[0].pid).not.toBe(rows[0].pid);
    });

    it("una connessione che cade dentro una transazione, fra due query, fa fallire solo la transazione", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});

        const transaction = db.transaction(async (tx) => {
            const { rows } = await tx.execute<{ pid: number }>(sql.raw(pidQuery));
            await terminate(rows[0].pid);
            await pause();
            await tx.execute(sql`SELECT 1`);
        });

        await expect(transaction).rejects.toThrow();
        await pause();
        expect(uncaught).toEqual([]);
        expect((await pool.query("SELECT 1 AS ok")).rows).toEqual([{ ok: 1 }]);
    });

    it("limita l'attesa di una connessione e la durata di una query", async () => {
        const client: PoolClient = await pool.connect();

        try {
            expect((await client.query("SHOW statement_timeout")).rows).toEqual([{ statement_timeout: "5min" }]);
        } finally {
            client.release();
        }

        expect(pool.options.connectionTimeoutMillis).toBe(30_000);
    });
});
