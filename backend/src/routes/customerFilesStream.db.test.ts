import fs from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import compression from "compression";
import express from "express";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { insertCustomer, insertUser } from "../test/db/fixtures";
import { errorHandler } from "../middleware/errorHandler";
import { customerFilePath } from "../services/customerFiles";
import customerFilesRouter from "./customerFiles";

/** Scaricamenti che si interrompono: un file che sparisce a metà, il client che se ne va. */
let workDir = "";
let userId = 0;
let server: http.Server | undefined;
const uncaught: Error[] = [];
const onUncaught = (error: Error) => uncaught.push(error);

const buildApp = () => {
    const app = express();
    app.use(compression());
    app.use(express.json());
    app.use((req, _res, next) => {
        req.user = { id: userId } as Express.Request["user"];
        next();
    });
    app.use("/api/customers/:customerId/files", customerFilesRouter);
    app.use(errorHandler);
    return app;
};

const base = (customerId: number) => `/api/customers/${customerId}/files`;

/** Crea i file passando dalle rotte; torna i loro id. */
const createFiles = async (customerId: number, names: string[]) => {
    const ids: number[] = [];

    for (const name of names) {
        const response = await request(buildApp())
            .post(`${base(customerId)}/new`)
            .send({ kind: "text", name });
        expect(response.status).toBe(201);
        ids.push(response.body.id);
    }

    return ids;
};

/** Gli stream aperti dalla rotta, senza aggiungere listener 'error' (nasconderebbero il guasto). */
const spyStreams = (before?: (filePath: string) => void) => {
    const original = fs.createReadStream;
    const streams: fs.ReadStream[] = [];
    vi.spyOn(fs, "createReadStream").mockImplementation(((filePath: string) => {
        before?.(filePath);
        const stream = original(filePath);
        streams.push(stream);
        return stream;
    }) as typeof fs.createReadStream);
    return streams;
};

/** Scarica e stacca al primo pezzo ricevuto. */
const abortAfterFirstChunk = async (url: string) => {
    server = buildApp().listen(0);
    const { port } = server.address() as AddressInfo;

    await new Promise<void>((resolve, reject) => {
        const call = http.get(`http://127.0.0.1:${port}${url}`, (res) => {
            res.once("data", () => {
                call.destroy();
                resolve();
            });
        });
        call.on("error", reject);
    });
};

const bigSize = 64 * 1024 * 1024;

beforeAll(async () => {
    workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "customer-files-stream-"));
    process.on("uncaughtExceptionMonitor", onUncaught);
});

afterAll(async () => {
    process.off("uncaughtExceptionMonitor", onUncaught);
    await fs.promises.rm(workDir, { recursive: true, force: true });
});

beforeEach(async () => {
    await fs.promises.rm(path.join(workDir, "data"), { recursive: true, force: true });
    vi.spyOn(process, "cwd").mockReturnValue(workDir);
    userId = (await insertUser()).id;
});

afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
    uncaught.length = 0;
    vi.restoreAllMocks();
});

describe("scaricamenti interrotti", () => {
    it("un file eliminato mentre lo ZIP si crea tronca solo quella risposta", async () => {
        const customer = await insertCustomer();
        const [first, second] = await createFiles(customer.id, ["uno", "due"]);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        // Sparisce dopo il controllo sul disco, appena prima di essere aperto.
        spyStreams((filePath) => {
            if (filePath === customerFilePath(second)) {
                fs.rmSync(filePath);
            }
        });
        const app = buildApp();

        await expect(
            request(app)
                .get(`${base(customer.id)}/zip?files=${first},${second}`)
                .buffer(true)
        ).rejects.toThrow(/aborted|socket hang up|ECONNRESET|Parse Error/i);

        expect(uncaught).toEqual([]);
        await vi.waitFor(() => expect(log).toHaveBeenCalledWith(expect.stringContaining("ZIP dei file interrotto")));
        expect((await request(app).get(`${base(customer.id)}/zip?files=${first}`)).status).toBe(200);
    });

    it("se il client se ne va, lo ZIP chiude il file aperto e non ne apre altri", async () => {
        const customer = await insertCustomer();
        const [first, second] = await createFiles(customer.id, ["grande", "dopo"]);
        await fs.promises.truncate(customerFilePath(first), bigSize);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const streams = spyStreams();

        await abortAfterFirstChunk(`${base(customer.id)}/zip?files=${first},${second}`);

        await vi.waitFor(() => expect(streams[0].closed).toBe(true), { timeout: 5000 });
        expect(streams).toHaveLength(1);
        expect(uncaught).toEqual([]);
        expect(log).not.toHaveBeenCalled();
    });

    it("se il client se ne va, lo scaricamento di un file lo chiude", async () => {
        const customer = await insertCustomer();
        const [id] = await createFiles(customer.id, ["grande"]);
        await fs.promises.truncate(customerFilePath(id), bigSize);
        const log = vi.spyOn(console, "error").mockImplementation(() => {});
        const streams = spyStreams();

        await abortAfterFirstChunk(`${base(customer.id)}/${id}/download`);

        await vi.waitFor(() => expect(streams[0].closed).toBe(true), { timeout: 5000 });
        expect(uncaught).toEqual([]);
        expect(log).not.toHaveBeenCalled();
    });

    it("lo ZIP riesce anche con i due punti nei nomi di file e cartelle", async () => {
        const customer = await insertCustomer();
        const [file] = await createFiles(customer.id, ["a:b"]);
        const folder = await request(buildApp())
            .post(`${base(customer.id)}/folders`)
            .send({ name: "c:d" });

        const zip = await request(buildApp())
            .get(`${base(customer.id)}/zip?files=${file}&folders=${folder.body.id}`)
            .buffer(true)
            .parse((res, callback) => {
                const chunks: Buffer[] = [];
                res.on("data", (chunk: Buffer) => chunks.push(chunk));
                res.on("end", () => callback(null, Buffer.concat(chunks)));
            });

        expect(zip.status).toBe(200);
        expect((zip.body as Buffer).toString("latin1")).toContain("a_b.txt");
        expect((zip.body as Buffer).toString("latin1")).toContain("c_d/");
    });
});
