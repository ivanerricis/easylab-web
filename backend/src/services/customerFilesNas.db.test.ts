import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { customerFileTable } from "../db/schema";
import { insertCustomer, insertUser } from "../test/db/fixtures";
import { customerFilePath, writeCustomerFile } from "./customerFiles";
import * as nas from "./customerFilesNas";
import { invalidateJsonSettingsCaches } from "./jsonSettingsStore";

/**
 * La copia dei file dei clienti sul NAS su un Postgres vero e con file veri. smbclient è
 * sostituito da un piccolo interprete degli stessi comandi (`cd`, `mkdir`, `put`, `get`, `del`,
 * `ls`) su una cartella temporanea: come il vero, va avanti anche se un comando fallisce, ed esce
 * con 0. Così si prova davvero che il codice controlla cosa è arrivato.
 */

// La cartella di lavoro va cambiata prima degli import: `jsonSettingsStore` fissa `data/` lì, e la
// copia sul NAS legge (e può scrivere) l'elenco degli id prenotati.
const workDir = vi.hoisted(() => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fsSync = require("node:fs") as typeof import("node:fs");
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { tmpdir } = require("node:os") as typeof import("node:os");
    const dir = fsSync.mkdtempSync(`${tmpdir()}/customer-files-nas-`);
    process.cwd = () => dir;
    return dir;
});

const smb = vi.hoisted(() => ({
    root: "",
    failPutFor: new Set<string>(),
    putError: "NT_STATUS_DISK_FULL",
    calls: [] as string[],
    /** Dopo quante sessioni il NAS non risponde più. */
    downAfter: Infinity,
}));

const unreachable = "do_connect: Connection to nas failed (Error NT_STATUS_HOST_UNREACHABLE)";

const report = vi.hoisted(() => ({ problems: [] as string[], resolved: [] as string[] }));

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
    reportBackupProblem: async (key: string) => {
        report.problems.push(key);
    },
    resolveBackupProblem: async (key: string) => {
        report.resolved.push(key);
    },
}));

vi.mock("./backupSmb", async (importOriginal) => {
    const original = await importOriginal<typeof import("./backupSmb")>();

    const listLine = (name: string, size: number) => `  ${name}   A   ${size}  Tue Dec 22 10:19:29 2026\n`;

    const runSmbClient = async (
        _config: unknown,
        command: string,
        _timeoutMs?: number,
        options: { tolerateExitCode?: boolean } = {}
    ) => {
        smb.calls.push(command);

        // Come il vero: con `tolerateExitCode` non lancia, restituisce il messaggio.
        if (smb.calls.length > smb.downAfter) {
            if (options.tolerateExitCode) {
                return `${unreachable}\n`;
            }

            throw new Error(unreachable);
        }

        let cwd = smb.root;
        let output = "";

        for (const part of command.split("; ")) {
            const [verb, ...args] = [...part.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2]!);
            const remote = (name: string) => path.join(cwd, name);

            if (verb === "mkdir") {
                const target = path.join(smb.root, args[0]!);

                if (fs.existsSync(target)) {
                    if (command.split("; ").length === 1) {
                        throw new Error("NT_STATUS_OBJECT_NAME_COLLISION making remote directory");
                    }
                } else {
                    fs.mkdirSync(target, { recursive: true });
                }
            } else if (verb === "cd") {
                cwd = path.join(smb.root, args[0]!);
            } else if (verb === "put") {
                if (smb.failPutFor.has(args[1]!)) {
                    output += `${smb.putError} writing ${args[1]}\n`;
                } else {
                    fs.copyFileSync(args[0]!, remote(args[1]!));
                }
            } else if (verb === "get") {
                if (fs.existsSync(remote(args[0]!))) {
                    fs.copyFileSync(remote(args[0]!), args[1]!);
                } else {
                    output += `NT_STATUS_OBJECT_NAME_NOT_FOUND opening remote file ${args[0]}\n`;
                }
            } else if (verb === "del") {
                fs.rmSync(remote(args[0]!), { force: true });
            } else if (verb === "ls") {
                const names = args[0] ? [args[0]] : fs.readdirSync(cwd);

                if (!args[0]) {
                    output +=
                        "  .   D   0  Tue Dec 22 10:19:29 2026\n   100 blocks of size 1024. 50 blocks available\n";
                }

                for (const name of names) {
                    if (fs.existsSync(remote(name))) {
                        output += listLine(name, fs.statSync(remote(name)).size);
                    } else {
                        output += `NT_STATUS_NO_SUCH_FILE listing ${name}\n`;
                    }
                }
            }
        }

        return output;
    };

    const testSmbConnection = async () => {
        await runSmbClient(undefined, "ls");
    };

    return { ...original, runSmbClient, testSmbConnection, ensureSmbRemoteDir: async () => undefined };
});

let userId = 0;

const remoteFile = (fileId: number) => path.join(smb.root, "lab", "customer-files", `${fileId}.enc`);

const insertFileRow = async (
    customerId: number,
    content: string,
    extra: Partial<typeof customerFileTable.$inferInsert> = {}
) => {
    const [row] = await db
        .insert(customerFileTable)
        .values({
            customerId,
            fileName: `f-${crypto.randomUUID()}.txt`,
            sizeBytes: Buffer.byteLength(content),
            contentType: "text/plain",
            uploadedBy: userId,
            ...extra,
        })
        .returning();
    await writeCustomerFile(row!.id, Buffer.from(content));
    return row!;
};

afterAll(async () => {
    await fs.promises.rm(workDir, { recursive: true, force: true });
});

beforeEach(async () => {
    smb.root = await fs.promises.mkdtemp(path.join(workDir, "nas-"));
    fs.mkdirSync(path.join(smb.root, "lab"));
    smb.failPutFor.clear();
    smb.putError = "NT_STATUS_DISK_FULL";
    smb.calls.length = 0;
    smb.downAfter = Infinity;
    report.problems.length = 0;
    report.resolved.length = 0;
    nas.resetCustomerFilesNasForTests();
    invalidateJsonSettingsCaches();
    await fs.promises.rm(path.join(workDir, "data"), { recursive: true, force: true });
    userId = (await insertUser()).id;
});

describe("copia dei file dei clienti sul NAS", () => {
    it("copia cifrati solo i file nuovi, in una sola sessione, e la seconda volta non ricopia niente", async () => {
        const customer = await insertCustomer();
        const one = await insertFileRow(customer.id, "uno");
        const two = await insertFileRow(customer.id, "secondo file");

        const first = await nas.syncCustomerFilesToNas();

        expect(first).toMatchObject({ status: "success", copied: 2 });
        expect(fs.statSync(remoteFile(one.id)).size).toBe(nas.encryptedSizeOf(3));
        expect(fs.readFileSync(remoteFile(two.id)).subarray(0, 4).toString()).toBe("MWB1");
        expect(fs.readFileSync(remoteFile(two.id)).includes(Buffer.from("secondo file"))).toBe(false);
        expect(smb.calls.filter((call) => call.includes("put ")).length).toBe(1);

        const rows = await db.select().from(customerFileTable);
        expect(rows.every((row) => row.nasCopiedAt !== null)).toBe(true);

        smb.calls.length = 0;
        const second = await nas.syncCustomerFilesToNas();
        expect(second).toMatchObject({ status: "success", copied: 0 });
        expect(smb.calls.some((call) => call.includes("put "))).toBe(false);
        expect(report.resolved).toContain("backup:customer-files-nas-failed");
    });

    it("non segna come copiato un file che il NAS non elenca, e lo segnala", async () => {
        const customer = await insertCustomer();
        const ok = await insertFileRow(customer.id, "va");
        const ko = await insertFileRow(customer.id, "non va");
        smb.failPutFor.add(`${ko.id}.enc`);

        const result = await nas.syncCustomerFilesToNas();

        expect(result).toMatchObject({ status: "failed" });
        expect(result?.error).toContain("NT_STATUS_DISK_FULL");
        expect(report.problems).toEqual(["backup:customer-files-nas-failed"]);

        const byId = new Map((await db.select().from(customerFileTable)).map((row) => [row.id, row]));
        // Quello arrivato resta segnato: la prossima volta si riprova solo l'altro.
        expect(byId.get(ok.id)?.nasCopiedAt).not.toBeNull();
        expect(byId.get(ko.id)?.nasCopiedAt).toBeNull();
        // Nessun file cifrato lasciato nella cartella di lavoro.
        expect(fs.readdirSync(path.join(workDir, "data", "tmp-nas"))).toEqual([]);
    });

    it("salta un file che manca sul disco, senza segnarlo", async () => {
        const customer = await insertCustomer();
        const row = await insertFileRow(customer.id, "sparito");
        fs.rmSync(customerFilePath(row.id));

        const result = await nas.syncCustomerFilesToNas();

        expect(result).toMatchObject({ status: "success", copied: 0, missingOnDisk: 1 });
        const [after] = await db.select().from(customerFileTable).where(eq(customerFileTable.id, row.id));
        expect(after?.nasCopiedAt).toBeNull();
    });
});

describe("pulizia sul NAS", () => {
    it("toglie dopo 30 giorni i file eliminati, tiene i recenti e toglie le copie senza riga", async () => {
        const customer = await insertCustomer();
        const old = await insertFileRow(customer.id, "vecchio");
        const recent = await insertFileRow(customer.id, "recente");
        const orphan = await insertFileRow(customer.id, "orfano");
        const neverCopied = await insertFileRow(customer.id, "mai copiato");
        await nas.syncCustomerFilesToNas();

        const days = (n: number) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
        await db
            .update(customerFileTable)
            .set({ deletedAt: days(31) })
            .where(eq(customerFileTable.id, old.id));
        await db
            .update(customerFileTable)
            .set({ deletedAt: days(2) })
            .where(eq(customerFileTable.id, recent.id));
        await db
            .update(customerFileTable)
            .set({ deletedAt: days(40), nasCopiedAt: null })
            .where(eq(customerFileTable.id, neverCopied.id));
        // Il cliente eliminato toglie anche le righe dei suoi file già eliminati.
        await db.delete(customerFileTable).where(eq(customerFileTable.id, orphan.id));

        await nas.purgeDeletedCustomerFiles(nasConfig);

        expect(fs.existsSync(remoteFile(old.id))).toBe(false);
        expect(fs.existsSync(remoteFile(orphan.id))).toBe(false);
        expect(fs.existsSync(remoteFile(recent.id))).toBe(true);

        const ids = (await db.select({ id: customerFileTable.id }).from(customerFileTable)).map((row) => row.id);
        expect(ids).toContain(recent.id);
        expect(ids).not.toContain(old.id);
        expect(ids).not.toContain(neverCopied.id);
    });

    it("non tocca le copie con id oltre la sequenza (ripristino di un backup più vecchio)", async () => {
        const customer = await insertCustomer();
        await insertFileRow(customer.id, "uno");
        await nas.syncCustomerFilesToNas();

        const [{ value }] = (
            await db.execute<{ value: number }>(sql`select last_value::int as value from customer_file_id_seq`)
        ).rows as [{ value: number }];
        const future = value + 50;
        fs.mkdirSync(path.dirname(remoteFile(future)), { recursive: true });
        fs.writeFileSync(remoteFile(future), "copia di un file caricato dopo il backup ripristinato");

        await nas.purgeDeletedCustomerFiles(nasConfig);

        expect(fs.existsSync(remoteFile(future))).toBe(true);
    });
});

describe("recupero dal NAS", () => {
    it("rimette sul disco solo i file che mancano, identici, e conta quelli che il NAS non ha", async () => {
        const customer = await insertCustomer();
        const content = crypto.randomBytes(300_000);
        const [big] = await db
            .insert(customerFileTable)
            .values({
                customerId: customer.id,
                fileName: "foto.jpg",
                sizeBytes: content.length,
                contentType: "image/jpeg",
                uploadedBy: userId,
            })
            .returning();
        await writeCustomerFile(big!.id, content);
        const kept = await insertFileRow(customer.id, "resta");
        const lost = await insertFileRow(customer.id, "mai sul NAS");
        await nas.syncCustomerFilesToNas();
        fs.rmSync(remoteFile(lost.id));

        fs.rmSync(customerFilePath(big!.id));
        fs.rmSync(customerFilePath(lost.id));
        smb.calls.length = 0;

        const result = await nas.recoverCustomerFilesFromNas();

        expect(result).toMatchObject({ status: "success", recovered: 1, notOnNas: 1 });
        expect(fs.readFileSync(customerFilePath(big!.id)).equals(content)).toBe(true);
        expect(fs.readFileSync(customerFilePath(kept.id), "utf8")).toBe("resta");
        expect(smb.calls.join(" ")).not.toContain(`get "${kept.id}.enc"`);
        expect(fs.readdirSync(path.join(workDir, "data", "tmp-nas"))).toEqual([]);
    });
});

describe("groupForSmb", () => {
    it("divide per numero di file e per dimensione, e un file grande va da solo", () => {
        const rows = [
            ...Array.from({ length: 120 }, (_, index) => ({ id: index, sizeBytes: 10 })),
            { id: 999, sizeBytes: 600 * 1024 * 1024 },
        ];
        const groups = nas.groupForSmb(rows);

        expect(groups.map((group) => group.length)).toEqual([50, 50, 20, 1]);
    });
});

const insertFiles = async (customerId: number, count: number) => {
    const rows = [];

    for (let index = 0; index < count; index += 1) {
        rows.push(await insertFileRow(customerId, `file ${index}`));
    }

    return rows;
};

const pendingIds = async () =>
    (await db.select().from(customerFileTable))
        .filter((row) => row.nasCopiedAt === null)
        .map((row) => row.id)
        .sort((a, b) => a - b);

const sessions = (verb: "put" | "get") => smb.calls.filter((call) => call.includes(`${verb} "`)).length;

const breakOnDisk = (fileId: number) => fs.writeFileSync(customerFilePath(fileId), "rovinato, di un'altra lunghezza");

describe("un file che non va non ferma gli altri", { timeout: 60_000 }, () => {
    it("copia il resto del gruppo e i gruppi dopo, e segnala quanti mancano", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 120);
        const bad = [rows[10]!.id, rows[70]!.id];
        smb.failPutFor.add(`${bad[0]}.enc`);
        breakOnDisk(bad[1]!);

        const result = await nas.syncCustomerFilesToNas();

        expect(result).toMatchObject({ status: "failed", copied: 118 });
        expect(result?.error).toContain("2 file non copiati, gli altri 118 sono a posto");
        expect(await pendingIds()).toEqual(bad);
        expect(report.problems).toEqual(["backup:customer-files-nas-failed"]);
        expect(report.resolved).toEqual([]);
    });

    it("un intero gruppo fallito con il NAS raggiungibile non ferma i successivi", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 60);
        smb.putError = "NT_STATUS_ACCESS_DENIED";
        rows.slice(0, 50).forEach((row) => smb.failPutFor.add(`${row.id}.enc`));

        const result = await nas.syncCustomerFilesToNas();

        expect(result).toMatchObject({ status: "failed", copied: 10 });
        expect(sessions("put")).toBe(2);
    });

    it("si ferma al primo gruppo se il NAS è pieno", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 60);
        rows.forEach((row) => smb.failPutFor.add(`${row.id}.enc`));

        const result = await nas.syncCustomerFilesToNas();

        expect(result?.error).toContain("Spazio esaurito sul NAS");
        expect(sessions("put")).toBe(1);
    });

    it("il secondo giro dopo il confronto con il NAS non conta due volte i falliti", async () => {
        const customer = await insertCustomer();
        const [gone, bad] = await insertFiles(customer.id, 2);
        smb.failPutFor.add(`${bad!.id}.enc`);
        await nas.syncCustomerFilesToNas();
        fs.rmSync(remoteFile(gone!.id));

        const result = await nas.syncCustomerFilesToNas({ forcePurge: true });

        expect(result).toMatchObject({ status: "failed", copied: 1 });
        expect(result?.error).toContain("1 file non copiato, l'altro è a posto");
    });

    it("si ferma quando il NAS cade, e conta i file già copiati", async () => {
        const customer = await insertCustomer();
        await insertFiles(customer.id, 160);
        // Il primo giro serve a sapere quale sessione è il primo `put`.
        await nas.syncCustomerFilesToNas();
        const firstPut = smb.calls.findIndex((call) => call.includes('put "'));
        await db.update(customerFileTable).set({ nasCopiedAt: null });
        nas.resetCustomerFilesNasForTests();
        smb.calls.length = 0;
        smb.downAfter = firstPut + 1;

        const result = await nas.syncCustomerFilesToNas();

        expect(result).toMatchObject({ status: "failed", copied: 50 });
        expect(result?.error).toContain("NT_STATUS_HOST_UNREACHABLE");
        // Il secondo gruppo e la prova di connessione, niente altro.
        expect(sessions("put")).toBe(2);
        expect(smb.calls.length).toBe(firstPut + 3);
    });

    it("segna i file arrivati anche se il NAS cade subito dopo", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 3);
        await nas.syncCustomerFilesToNas();
        const firstPut = smb.calls.findIndex((call) => call.includes('put "'));
        await db.update(customerFileTable).set({ nasCopiedAt: null });
        nas.resetCustomerFilesNasForTests();
        smb.calls.length = 0;
        smb.failPutFor.add(`${rows[1]!.id}.enc`);
        fs.rmSync(remoteFile(rows[1]!.id));
        smb.downAfter = firstPut + 1;

        const result = await nas.syncCustomerFilesToNas();

        expect(result).toMatchObject({ copied: 2 });
        expect(await pendingIds()).toEqual([rows[1]!.id]);
    });

    it("rimette i file scaricati anche se il NAS cade subito dopo", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 3);
        await nas.syncCustomerFilesToNas();
        fs.rmSync(remoteFile(rows[1]!.id));
        rows.forEach((row) => fs.rmSync(customerFilePath(row.id)));
        smb.calls.length = 0;
        smb.downAfter = 1;

        const result = await nas.recoverCustomerFilesFromNas();

        expect(result).toMatchObject({ status: "failed", recovered: 2 });
        expect(fs.existsSync(customerFilePath(rows[0]!.id))).toBe(true);
        expect(fs.existsSync(customerFilePath(rows[2]!.id))).toBe(true);
    });

    it("il recupero si ferma subito se il NAS non risponde", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 60);
        rows.forEach((row) => fs.rmSync(customerFilePath(row.id)));
        smb.calls.length = 0;
        smb.downAfter = 0;

        const result = await nas.recoverCustomerFilesFromNas();

        expect(result).toMatchObject({ status: "failed", recovered: 0 });
        expect(result.error).toContain("NT_STATUS_HOST_UNREACHABLE");
        expect(sessions("get")).toBe(1);
        expect(smb.calls.length).toBe(2);
    });

    it("il recupero salta una copia rovinata e rimette tutte le altre", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 60);
        await nas.syncCustomerFilesToNas();
        const broken = rows[5]!;
        fs.writeFileSync(remoteFile(broken.id), crypto.randomBytes(100));
        rows.forEach((row) => fs.rmSync(customerFilePath(row.id)));

        const result = await nas.recoverCustomerFilesFromNas();

        expect(result).toMatchObject({ status: "failed", recovered: 59, failed: 1, notOnNas: 0 });
        expect(result.error).toContain("1 file non recuperato, 59 file rimessi sul disco");
        expect(fs.existsSync(customerFilePath(broken.id))).toBe(false);
        expect(fs.existsSync(customerFilePath(rows[59]!.id))).toBe(true);
        expect(fs.readdirSync(path.join(workDir, "data", "tmp-nas"))).toEqual([]);
    });

    it("non lascia file aperti per quelli che mancano sul disco", async () => {
        const customer = await insertCustomer();
        const rows = await insertFiles(customer.id, 3);
        rows.forEach((row) => fs.rmSync(customerFilePath(row.id)));
        const open = new Set<number>();
        const originalOpen = fs.open;
        const originalClose = fs.close;
        // Gli stream aprono e chiudono con queste due.
        fs.open = ((...args: unknown[]) => {
            const done = args.pop() as (error: unknown, fd: number) => void;
            (originalOpen as unknown as (...all: unknown[]) => void)(...args, (error: unknown, fd: number) => {
                if (!error) {
                    open.add(fd);
                }

                done(error, fd);
            });
        }) as unknown as typeof fs.open;
        fs.close = ((fd: number, done?: fs.NoParamCallback) => {
            open.delete(fd);
            originalClose(fd, done);
        }) as typeof fs.close;

        try {
            await nas.syncCustomerFilesToNas();
            await new Promise((resolve) => setTimeout(resolve, 200));
        } finally {
            fs.open = originalOpen;
            fs.close = originalClose;
        }

        expect([...open]).toEqual([]);
    });
});
