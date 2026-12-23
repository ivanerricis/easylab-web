/**
 * Gli id dei file dei clienti dopo un ripristino, e i segni di copia sul NAS, su un Postgres vero
 * con file veri. smbclient è sostituito: `ls` risponde con l'elenco che il test decide, `put` e
 * `del` lo aggiornano.
 */
import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { customerFileTable } from "../db/schema";
import {
    getLastIssuedFileId,
    getNasMarkGeneration,
    markFilesCopiedToNas,
    resetNasCopyMarks,
} from "../db/queries/customerFile";
import { insertCustomer, insertUser } from "../test/db/fixtures";
import { customerFilePath, moveUploadIntoPlace, writeCustomerFile } from "./customerFiles";
import * as ids from "./customerFileIds";
import { purgeDeletedCustomerFiles, resetCustomerFilesNasForTests, syncCustomerFilesToNas } from "./customerFilesNas";
import { invalidateJsonSettingsCaches } from "./jsonSettingsStore";

// La cartella di lavoro va cambiata prima degli import: `jsonSettingsStore` fissa `data/` lì.
const workDir = vi.hoisted(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fsSync = require("node:fs") as typeof import("node:fs");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { tmpdir } = require("node:os") as typeof import("node:os");
    const dir = fsSync.mkdtempSync(`${tmpdir()}/customer-file-ids-`);
    process.cwd = () => dir;
    return dir;
});

const smb = vi.hoisted(() => ({
    files: new Map<string, number>(),
    deleted: [] as string[],
    listingError: null as string | null,
    beforeListing: null as null | (() => Promise<unknown>),
}));

const nasConfig = vi.hoisted(() => ({
    host: "nas",
    share: "backups",
    path: "lab",
    domain: "",
    port: 445,
    username: "u",
    password: "p",
}));

vi.mock("./backupKey", () => ({ getOrCreateBackupKey: async () => Buffer.alloc(32, 7) }));

vi.mock("./backupManager", () => ({
    getNasConfig: async () => nasConfig,
    reportBackupProblem: async () => undefined,
    resolveBackupProblem: async () => undefined,
}));

vi.mock("./backupSmb", async (importOriginal) => {
    const original = await importOriginal<typeof import("./backupSmb")>();
    const line = (name: string, size: number) => `  ${name}   A   ${size}  Tue Dec 22 10:19:29 2026\n`;

    const runSmbClient = async (_config: unknown, command: string) => {
        let output = "";

        for (const part of command.split("; ")) {
            const [verb, ...args] = [...part.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!);

            if (verb === "put") {
                await smb.beforeListing?.();
                smb.files.set(args[1]!, fs.statSync(args[0]!).size);
            } else if (verb === "del") {
                smb.files.delete(args[0]!);
                smb.deleted.push(args[0]!);
            } else if (verb === "ls" && args[0]) {
                output += smb.files.has(args[0]) ? line(args[0], smb.files.get(args[0])!) : "";
            } else if (verb === "ls") {
                if (smb.listingError) {
                    return smb.listingError;
                }

                output += "  .    D    0  Tue Dec 22 10:19:29 2026\n";
                output += [...smb.files].map(([name, size]) => line(name, size)).join("");
                output += "\n\t\t100 blocks of size 1024. 50 blocks available\n";
            }
        }

        return output;
    };

    return { ...original, runSmbClient, ensureSmbRemoteDir: async () => undefined };
});

const rangesPath = path.join(workDir, "data", "customer-file-reserved-ids.json");
const readRangesFile = () => (JSON.parse(fs.readFileSync(rangesPath, "utf8")) as { ranges: unknown }).ranges;
const setSequence = (value: number) => db.execute(sql`select setval('customer_file_id_seq', ${value}::bigint, true)`);

let customerId = 0;
let userId = 0;

const addFile = async (content = "x") => {
    const [row] = await db
        .insert(customerFileTable)
        .values({
            customerId,
            fileName: `f-${crypto.randomUUID()}.txt`,
            sizeBytes: content.length,
            contentType: "text/plain",
            uploadedBy: userId,
        })
        .returning();
    await writeCustomerFile(row!.id, Buffer.from(content));
    return row!;
};

const marks = async () =>
    (await db.select().from(customerFileTable).orderBy(customerFileTable.id)).map((row) => row.nasCopiedAt !== null);

afterAll(async () => {
    await fs.promises.rm(workDir, { recursive: true, force: true });
});

beforeEach(async () => {
    await fs.promises.rm(path.join(workDir, "data"), { recursive: true, force: true });
    invalidateJsonSettingsCaches();
    resetCustomerFilesNasForTests();
    smb.files.clear();
    smb.deleted.length = 0;
    smb.listingError = null;
    smb.beforeListing = null;
    customerId = (await insertCustomer()).id;
    userId = (await insertUser()).id;
});

describe("prenotazione degli id", () => {
    it("senza niente da alzare non scrive niente", async () => {
        await addFile();

        await ids.reserveCustomerFileIds(0);

        expect(fs.existsSync(rangesPath)).toBe(false);
        expect(await getLastIssuedFileId()).toBe(1);
    });

    it("dopo un ripristino rialza la sequenza e la pulizia del NAS non tocca i file saltati", async () => {
        await addFile();
        await addFile("dopo il backup");
        await addFile("dopo il backup");
        const last = await ids.readLastCustomerFileId();
        // Il ripristino di un backup preso dopo il primo file.
        await db.delete(customerFileTable).where(sql`id > 1`);
        await setSequence(1);
        smb.files.set("2.enc", 40);
        smb.files.set("3.enc", 40);

        await ids.reserveCustomerFileIds(last);

        expect(await getLastIssuedFileId()).toBe(3);
        expect(readRangesFile()).toEqual([[2, 3]]);
        await purgeDeletedCustomerFiles(nasConfig);
        expect(smb.deleted).toEqual([]);
        expect((await addFile("nuovo")).id).toBe(4);
        expect(fs.readFileSync(customerFilePath(2), "utf8")).toBe("dopo il backup");
    });

    it("guarda i file su disco, non abbassa mai la sequenza e unisce gli intervalli", async () => {
        fs.mkdirSync(path.dirname(customerFilePath(7)), { recursive: true });
        fs.writeFileSync(customerFilePath(7), "orfano");

        await ids.reserveCustomerFileIds(0);
        await ids.reserveCustomerFileIds(3);
        expect(await getLastIssuedFileId()).toBe(7);

        await ids.reserveCustomerFileIds(9);
        expect(readRangesFile()).toEqual([[1, 9]]);
    });

    it("con l'elenco illeggibile alza la sequenza, non lo riscrive e non cancella copie senza riga", async () => {
        await setSequence(5);
        fs.mkdirSync(path.dirname(rangesPath), { recursive: true });
        fs.writeFileSync(rangesPath, "{ rotto");
        smb.files.set("2.enc", 40);

        await ids.reserveCustomerFileIds(8);
        await purgeDeletedCustomerFiles(nasConfig);

        expect(await getLastIssuedFileId()).toBe(8);
        expect(fs.readFileSync(rangesPath, "utf8")).toBe("{ rotto");
        expect(smb.deleted).toEqual([]);
    });

    it("senza intervalli la pulizia toglie ancora le copie senza riga", async () => {
        await setSequence(5);
        smb.files.set("2.enc", 40);

        await purgeDeletedCustomerFiles(nasConfig);

        expect(smb.deleted).toEqual(["2.enc"]);
    });
});

describe("file già presente con lo stesso id", () => {
    it("non lo sovrascrive, né da editor né da caricamento", async () => {
        const upload = path.join(workDir, "upload");
        fs.mkdirSync(path.dirname(customerFilePath(1)), { recursive: true });
        fs.writeFileSync(customerFilePath(1), "di un altro cliente");
        fs.writeFileSync(customerFilePath(2), "di un altro cliente");
        fs.writeFileSync(upload, "nuovo");
        await setSequence(5);

        await expect(writeCustomerFile(1, Buffer.from("nuovo"))).rejects.toMatchObject({ statusCode: 409 });
        await expect(moveUploadIntoPlace(upload, 2)).rejects.toMatchObject({ statusCode: 409 });

        expect(fs.readFileSync(customerFilePath(1), "utf8")).toBe("di un altro cliente");
        expect(fs.readFileSync(customerFilePath(2), "utf8")).toBe("di un altro cliente");
        expect(fs.readdirSync(path.dirname(customerFilePath(1)))).toEqual(["1", "2"]);
        // Le due prenotazioni partono da sole: si aspettano entrambe, o la seconda finirebbe nel
        // test dopo.
        await vi.waitFor(() => expect(readRangesFile()).toEqual([[1, 2]]));
    });
});

describe("caricamento rifiutato perché il file c'è già", () => {
    // Ripristino da terminale senza riavvio: sequenza indietro, file sul disco e sul NAS senza riga.
    it.each([
        { leftovers: [2, 3], expected: [[2, 3]] },
        { leftovers: [2], expected: [[2, 2]] },
    ])("ricorda anche l'id consumato: la pulizia non tocca $leftovers", async ({ leftovers, expected }) => {
        await setSequence(1);

        for (const id of leftovers) {
            fs.mkdirSync(path.dirname(customerFilePath(id)), { recursive: true });
            fs.writeFileSync(customerFilePath(id), "di un altro cliente");
            smb.files.set(`${id}.enc`, 40);
        }

        await expect(
            db.transaction(async (tx) => {
                const [row] = await tx
                    .insert(customerFileTable)
                    .values({ customerId, fileName: "a.txt", sizeBytes: 1, uploadedBy: userId })
                    .returning();
                await writeCustomerFile(row!.id, Buffer.from("x"));
            })
        ).rejects.toMatchObject({ statusCode: 409 });

        await vi.waitFor(() => expect(readRangesFile()).toEqual(expected));
        await vi.waitFor(async () => expect(await getLastIssuedFileId()).toBe(leftovers.at(-1)));
        await purgeDeletedCustomerFiles(nasConfig);
        expect(smb.deleted).toEqual([]);
    });
});

describe("segni di copia sul NAS", () => {
    it("un azzeramento vale anche per una copia partita prima", async () => {
        const row = await addFile();
        const generation = getNasMarkGeneration();

        await resetNasCopyMarks();

        expect(await markFilesCopiedToNas([row.id], new Date(), generation)).toBe(false);
        expect(await marks()).toEqual([false]);
    });

    it("azzerare durante la copia lascia il file da copiare", async () => {
        await addFile();
        smb.beforeListing = () => resetNasCopyMarks();

        const result = await syncCustomerFilesToNas();

        expect(result).toMatchObject({ status: "success", copied: 0 });
        expect(await marks()).toEqual([false]);
    });

    it("ricopia nello stesso giro un file che sul NAS non c'è più", async () => {
        const row = await addFile();
        await addFile();
        await syncCustomerFilesToNas();
        smb.files.delete(`${row.id}.enc`);

        const result = await syncCustomerFilesToNas({ forcePurge: true });

        expect(result).toMatchObject({ status: "success", copied: 1 });
        expect(smb.files.has(`${row.id}.enc`)).toBe(true);
        expect(await marks()).toEqual([true, true]);
    });

    it("un elenco con errori non azzera niente", async () => {
        const row = await addFile();
        await markFilesCopiedToNas([row.id], new Date());
        smb.listingError = "cd \\lab\\customer-files\\: NT_STATUS_OBJECT_NAME_NOT_FOUND\n  .    D    0\n";

        await purgeDeletedCustomerFiles(nasConfig);

        expect(await marks()).toEqual([true]);
    });

    it("un file eliminato e mai ricopiato esce dal database", async () => {
        const row = await addFile();
        await markFilesCopiedToNas([row.id], new Date());
        await db
            .update(customerFileTable)
            .set({ deletedAt: new Date(Date.now() - 40 * 24 * 60 * 60 * 1000) })
            .where(eq(customerFileTable.id, row.id));
        await resetNasCopyMarks();

        await purgeDeletedCustomerFiles(nasConfig);

        expect(await marks()).toEqual([]);
    });
});
