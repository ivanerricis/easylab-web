import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import express from "express";
import request from "supertest";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { customerFileTable, customerFolderTable } from "../db/schema";
import { deleteCustomerById } from "../db/queries/customer";
import { insertCustomer, insertUser } from "../test/db/fixtures";
import { errorHandler } from "../middleware/errorHandler";
import { customerFilePath } from "../services/customerFiles";
import customerFilesRouter, { parseRelativePath } from "./customerFiles";
import customerFileSearchRouter from "./customerFileSearch";

/**
 * Le rotte dei file dei clienti su un Postgres vero e con file veri, in una cartella temporanea
 * al posto di `data/` (si sposta `process.cwd()`), così il test non tocca i dati di sviluppo.
 */
let workDir = "";
let userId = 0;

const buildApp = () => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
        req.user = { id: userId } as Express.Request["user"];
        next();
    });
    app.use("/api/customers/:customerId/files", customerFilesRouter);
    app.use("/api/customer-files", customerFileSearchRouter);
    app.use(errorHandler);
    return app;
};

const base = (customerId: number) => `/api/customers/${customerId}/files`;

const uploadFiles = (
    customerId: number,
    files: { path: string; content: string }[],
    fields: Record<string, string> = {}
) => {
    let call = request(buildApp()).post(base(customerId));

    for (const [key, value] of Object.entries({ paths: JSON.stringify(files.map((file) => file.path)), ...fields })) {
        call = call.field(key, value);
    }

    for (const file of files) {
        call = call.attach("files", Buffer.from(file.content), path.basename(file.path));
    }

    return call;
};

const activeFiles = () =>
    db
        .select()
        .from(customerFileTable)
        .then((rows) => rows.filter((row) => row.deletedAt === null));

beforeAll(async () => {
    workDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "customer-files-"));
    await fs.promises.cp(
        path.join(process.cwd(), "public", "file-templates"),
        path.join(workDir, "public", "file-templates"),
        { recursive: true }
    );
    vi.spyOn(process, "cwd").mockReturnValue(workDir);
});

afterAll(async () => {
    vi.restoreAllMocks();
    await fs.promises.rm(workDir, { recursive: true, force: true });
});

beforeEach(async () => {
    // Gli id ripartono da 1 a ogni test: un file rimasto dal test prima non si può sovrascrivere.
    await fs.promises.rm(path.join(workDir, "data"), { recursive: true, force: true });
    userId = (await insertUser()).id;
});

describe("parseRelativePath", () => {
    it("divide il percorso e pulisce i nomi", () => {
        expect(parseRelativePath("Foto\\2024/ a.jpg ")).toEqual(["Foto", "2024", "a.jpg"]);
    });

    it.each(["../segreto.txt", "a/./b.txt", "a/../../b.txt", "", "/"])("rifiuta %j", (value) => {
        expect(parseRelativePath(value)).toBeNull();
    });
});

describe("customer files routes", () => {
    it("carica una cartella intera creando le sottocartelle, e il file scaricato è identico", async () => {
        const customer = await insertCustomer();

        const response = await uploadFiles(customer.id, [
            { path: "Progetto/doc/offerta.pdf", content: "uno" },
            { path: "Progetto/doc/note.txt", content: "due" },
            { path: "Progetto/foto.jpg", content: "tre" },
        ]);

        expect(response.status).toBe(201);
        const folders = await db.select().from(customerFolderTable);
        expect(folders.map((folder) => folder.name).sort()).toEqual(["Progetto", "doc"]);

        const offerta = (await activeFiles()).find((file) => file.fileName === "offerta.pdf")!;
        const download = await request(buildApp())
            .get(`${base(customer.id)}/${offerta.id}/download`)
            .buffer(true)
            .parse((res, callback) => {
                const chunks: Buffer[] = [];
                res.on("data", (chunk: Buffer) => chunks.push(chunk));
                res.on("end", () => callback(null, Buffer.concat(chunks)));
            });

        expect(download.status).toBe(200);
        expect((download.body as Buffer).toString()).toBe("uno");
        expect(download.headers["content-type"]).toBe("application/octet-stream");
        expect(download.headers["content-disposition"]).toContain("attachment");
        expect(download.headers["x-content-type-options"]).toBe("nosniff");
        // Niente compressione al volo: vedi `no-transform` nella rotta.
        expect(download.headers["cache-control"]).toContain("no-transform");

        const root = await request(buildApp()).get(base(customer.id));
        expect(root.body.folders).toEqual([expect.objectContaining({ name: "Progetto", itemCount: 2 })]);
    });

    it("rifiuta un percorso che esce dalla cartella, senza lasciare file temporanei", async () => {
        const customer = await insertCustomer();

        const response = await uploadFiles(customer.id, [{ path: "../fuori.txt", content: "x" }]);

        expect(response.status).toBe(400);
        expect(await activeFiles()).toHaveLength(0);
        expect(await fs.promises.readdir(path.join(workDir, "data", "tmp-uploads"))).toEqual([]);
    });

    it("con un nome già presente: errore, Sostituisci o Rinomina", async () => {
        const customer = await insertCustomer();
        await uploadFiles(customer.id, [{ path: "a.txt", content: "vecchio" }]);
        const [old] = await activeFiles();

        const conflicts = await request(buildApp())
            .post(`${base(customer.id)}/conflicts`)
            .send({ paths: ["A.TXT", "b.txt", "Nuova/a.txt"] });
        expect(conflicts.body).toEqual({ conflicts: [0] });

        expect((await uploadFiles(customer.id, [{ path: "a.txt", content: "x" }])).status).toBe(409);

        await uploadFiles(customer.id, [{ path: "a.txt", content: "rinominato" }], { conflict: "rename" });
        expect((await activeFiles()).map((file) => file.fileName).sort()).toEqual(["a (2).txt", "a.txt"]);

        await uploadFiles(customer.id, [{ path: "a.txt", content: "nuovo" }], { conflict: "replace" });
        const replaced = (await activeFiles()).find((file) => file.fileName === "a.txt")!;
        expect(replaced.id).not.toBe(old.id);
        expect(fs.existsSync(customerFilePath(old.id))).toBe(false);
        expect(await fs.promises.readFile(customerFilePath(replaced.id), "utf8")).toBe("nuovo");
    });

    it("un file o una cartella di un altro cliente risponde 404", async () => {
        const owner = await insertCustomer();
        const other = await insertCustomer();
        await uploadFiles(owner.id, [{ path: "Dir/a.txt", content: "x" }]);
        const [file] = await activeFiles();
        const [folder] = await db.select().from(customerFolderTable);

        expect((await request(buildApp()).get(`${base(other.id)}/${file.id}/download`)).status).toBe(404);
        expect((await request(buildApp()).delete(`${base(other.id)}/${file.id}`)).status).toBe(404);
        expect((await request(buildApp()).get(`${base(other.id)}?folderId=${folder.id}`)).status).toBe(404);
        expect(
            (
                await request(buildApp())
                    .post(`${base(other.id)}/folders`)
                    .send({ name: "x", parentId: folder.id })
            ).status
        ).toBe(404);
        expect(
            (
                await request(buildApp())
                    .patch(`${base(other.id)}/${file.id}`)
                    .send({ fileName: "rubato.txt" })
            ).status
        ).toBe(404);
    });

    it("la ricerca globale trova i file per nome in tutti i clienti, senza accenti né eliminati", async () => {
        const first = await insertCustomer({ firstName: "Anna", lastName: "Romano" });
        const second = await insertCustomer({ kind: "company", companyName: "Rossi Srl", firstName: null });
        await uploadFiles(first.id, [{ path: "Preventivi/Fàttura 12.pdf", content: "x" }]);
        await uploadFiles(second.id, [
            { path: "fattura-marzo.txt", content: "y" },
            { path: "contratto.txt", content: "z" },
        ]);
        const gone = (await activeFiles()).find((file) => file.fileName === "contratto.txt");
        await request(buildApp()).delete(`${base(second.id)}/${gone?.id}`);
        await uploadFiles(second.id, [{ path: "vecchia fattura.txt", content: "w" }]);
        await request(buildApp()).delete(
            `${base(second.id)}/${(await activeFiles()).find((file) => file.fileName === "vecchia fattura.txt")?.id}`
        );

        const response = await request(buildApp()).get("/api/customer-files?search=FATTURA");

        expect(response.status).toBe(200);
        expect(
            (response.body.items as { fileName: string; customerName: string; folderName: string | null }[])
                .map((item) => [item.fileName, item.customerName, item.folderName])
                .sort()
        ).toEqual([
            ["Fàttura 12.pdf", "Anna Romano", "Preventivi"],
            ["fattura-marzo.txt", "Rossi Srl", null],
        ]);
        expect((await request(buildApp()).get("/api/customer-files?search=contratto")).body.items).toEqual([]);
        expect((await request(buildApp()).get("/api/customer-files?search=f")).body.items).toEqual([]);
        expect(
            (await request(buildApp()).get("/api/customer-files?search=fattura&pageSize=1")).body.items
        ).toHaveLength(1);
    });

    it("eliminare una cartella annidata nasconde i file ma ne tiene le righe per il NAS", async () => {
        const customer = await insertCustomer();
        await uploadFiles(customer.id, [
            { path: "A/B/C/profondo.txt", content: "x" },
            { path: "A/vicino.txt", content: "y" },
            { path: "fuori.txt", content: "z" },
        ]);
        const [folderA] = await db.select().from(customerFolderTable).where(eq(customerFolderTable.name, "A"));

        const response = await request(buildApp()).delete(`${base(customer.id)}/folders/${folderA.id}`);

        expect(response.body).toMatchObject({ deletedFiles: 2 });
        expect(await db.select().from(customerFolderTable)).toHaveLength(0);
        const rows = await db.select().from(customerFileTable);
        expect(rows).toHaveLength(3);
        expect(
            rows
                .filter((row) => row.deletedAt !== null)
                .map((row) => row.fileName)
                .sort()
        ).toEqual(["profondo.txt", "vicino.txt"]);
        for (const row of rows.filter((item) => item.deletedAt !== null)) {
            expect(fs.existsSync(customerFilePath(row.id))).toBe(false);
        }
    });

    it("non sposta una cartella dentro una sua sottocartella", async () => {
        const customer = await insertCustomer();
        await uploadFiles(customer.id, [{ path: "A/B/x.txt", content: "x" }]);
        const folders = await db.select().from(customerFolderTable);
        const a = folders.find((folder) => folder.name === "A")!;
        const b = folders.find((folder) => folder.name === "B")!;

        const intoChild = await request(buildApp())
            .patch(`${base(customer.id)}/folders/${a.id}`)
            .send({ parentId: b.id });
        const intoItself = await request(buildApp())
            .patch(`${base(customer.id)}/folders/${a.id}`)
            .send({ parentId: a.id });
        const toRoot = await request(buildApp())
            .patch(`${base(customer.id)}/folders/${b.id}`)
            .send({ parentId: null });

        expect(intoChild.status).toBe(400);
        expect(intoItself.status).toBe(400);
        expect(toRoot.status).toBe(200);
    });

    it("crea un testo vuoto, lo modifica con un id nuovo, e crea un Word dal modello", async () => {
        const customer = await insertCustomer();

        const created = await request(buildApp())
            .post(`${base(customer.id)}/new`)
            .send({ kind: "markdown", name: "Appunti" });
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ fileName: "Appunti.md", sizeBytes: 0 });

        const saved = await request(buildApp())
            .put(`${base(customer.id)}/${created.body.id}/content`)
            .set("Content-Type", "text/plain")
            .send("# Titolo\nàèì");
        expect(saved.status).toBe(200);
        expect(saved.body.id).not.toBe(created.body.id);

        const content = await request(buildApp()).get(`${base(customer.id)}/${saved.body.id}/content`);
        expect(content.body.content).toBe("# Titolo\nàèì");
        expect((await request(buildApp()).get(`${base(customer.id)}/${created.body.id}/content`)).status).toBe(404);

        const word = await request(buildApp())
            .post(`${base(customer.id)}/new`)
            .send({ kind: "word", name: "Verbale.docx" });
        expect(word.body.fileName).toBe("Verbale.docx");
        expect((await fs.promises.readFile(customerFilePath(word.body.id))).subarray(0, 2).toString()).toBe("PK");
        expect((await request(buildApp()).get(`${base(customer.id)}/${word.body.id}/content`)).status).toBe(400);
    });

    it("segnala un file che manca su disco invece di rompere la lista", async () => {
        const customer = await insertCustomer();
        await uploadFiles(customer.id, [{ path: "a.txt", content: "x" }]);
        const [file] = await activeFiles();
        await fs.promises.rm(customerFilePath(file.id));

        const list = await request(buildApp()).get(base(customer.id));
        const download = await request(buildApp()).get(`${base(customer.id)}/${file.id}/download`);

        expect(list.body.files).toEqual([expect.objectContaining({ id: file.id, missing: true })]);
        expect(download.status).toBe(404);
    });

    it("lo ZIP della selezione contiene i file scelti e le cartelle con il loro contenuto, ed elenca i mancanti", async () => {
        const customer = await insertCustomer();
        await uploadFiles(customer.id, [
            { path: "Progetto/doc/offerta.pdf", content: "contenuto-offerta" },
            { path: "Progetto/foto.jpg", content: "contenuto-foto" },
            { path: "note.txt", content: "contenuto-note" },
            { path: "altro.txt", content: "contenuto-altro" },
        ]);
        const files = await activeFiles();
        const byName = (name: string) => files.find((file) => file.fileName === name)!;
        const [progetto] = await db.select().from(customerFolderTable).where(eq(customerFolderTable.name, "Progetto"));
        await fs.promises.rm(customerFilePath(byName("foto.jpg").id));

        const zip = await request(buildApp())
            .get(`${base(customer.id)}/zip?files=${byName("note.txt").id}&folders=${progetto.id}`)
            .buffer(true)
            .parse((res, callback) => {
                const chunks: Buffer[] = [];
                res.on("data", (chunk: Buffer) => chunks.push(chunk));
                res.on("end", () => callback(null, Buffer.concat(chunks)));
            });

        expect(zip.status).toBe(200);
        expect(zip.headers["content-type"]).toBe("application/zip");
        const body = (zip.body as Buffer).toString("latin1");
        // Senza compressione nomi e contenuti si leggono nel file così come sono.
        expect(body.startsWith("PK")).toBe(true);
        expect(body).toContain("Progetto/doc/offerta.pdf");
        expect(body).toContain("contenuto-offerta");
        expect(body).toContain("contenuto-note");
        expect(body).not.toContain("contenuto-altro");
        expect(body).toContain("File mancanti.txt");
        expect(body).toContain("Progetto/foto.jpg");

        const empty = await request(buildApp()).get(`${base(customer.id)}/zip`);
        expect(empty.status).toBe(400);
        const otherCustomer = await insertCustomer();
        const foreign = await request(buildApp()).get(`${base(otherCustomer.id)}/zip?folders=${progetto.id}`);
        expect(foreign.status).toBe(404);
    });

    it("il cliente con file attivi non si elimina; con soli file eliminati e cartelle vuote sì", async () => {
        const customer = await insertCustomer();
        await uploadFiles(customer.id, [{ path: "Dir/a.txt", content: "x" }]);

        await expect(deleteCustomerById(customer.id)).rejects.toThrow(/1 file/);

        const [file] = await activeFiles();
        await request(buildApp()).delete(`${base(customer.id)}/${file.id}`);

        await expect(deleteCustomerById(customer.id)).resolves.toHaveLength(1);
        expect(await db.select().from(customerFileTable)).toHaveLength(0);
        expect(await db.select().from(customerFolderTable)).toHaveLength(0);
    });
});
