/**
 * Andata e ritorno di un backup con i programmi veri (pg_dump, psql, tar) sul Postgres dei test:
 * ciò che si salva deve tornare byte per byte, e un ripristino che fallisce non deve toccare nulla.
 *
 * Servono pg_dump, psql e tar. Dove mancano i test si saltano, tranne in CI, dove falliscono.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { pool } from "../db";
import { contractTable } from "../db/schema";
import { insertContract, insertCustomer, insertLabIntervention } from "../test/db/fixtures";
import { decryptArchiveFile } from "./backupCrypto";
import { buildArchiveFilePath } from "./backupFiles";
import { createBackupArchive, runTar } from "./backupProcess";
import { restoreBackupFromExisting, restoreBackupFromUpload } from "./backupRestore";
import { stageSignedContractFile } from "./signedContractFiles";

// Tutti i percorsi dell'app partono da `process.cwd()` (data/, backups/, drizzle/): qui punta a
// una cartella temporanea, da prima degli import, per non toccare i dati veri.
const { root, cwdSpy, missingTools } = vi.hoisted(() => {
    const nodeFs = process.getBuiltinModule("node:fs");
    const nodeOs = process.getBuiltinModule("node:os");
    const nodePath = process.getBuiltinModule("node:path");
    const { spawnSync: run } = process.getBuiltinModule("node:child_process");
    const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "backup-roundtrip-"));

    nodeFs.cpSync(nodePath.resolve("drizzle"), nodePath.join(dir, "drizzle"), { recursive: true });

    return {
        root: dir,
        cwdSpy: vi.spyOn(process, "cwd").mockReturnValue(dir),
        missingTools: ["pg_dump", "psql", "tar"].filter((tool) => run(tool, ["--version"]).status !== 0),
    };
});

const skip = missingTools.length > 0 && !process.env.CI;

if (skip) {
    console.warn(`Test di andata e ritorno del backup saltato: manca ${missingTools.join(", ")} in questa macchina.`);
}

afterAll(async () => {
    cwdSpy.mockRestore();
    await fs.promises.rm(root, { recursive: true, force: true });
});

// Tutto ciò che un dump o la sua rilettura può rovinare: separatori di riga Unicode, ritorni a
// capo, tabulazioni, backslash (anche nella forma `\.` che chiude un COPY), emoji e accenti.
const nastyText =
    "prima\u2028seconda\u2029terza\r\nquarta\rquinta\tcol \\ back\\slash\n\\.\n\\restrict x\nCittà è già 🛠️ 'apici' \"doppi\" ;";

/** Ogni riga di ogni tabella, nella forma testuale di Postgres. */
const snapshotDatabase = async () => {
    const tables = await pool.query<{ tablename: string }>(
        "select tablename from pg_tables where schemaname = 'public' order by tablename"
    );
    const snapshot: Record<string, string[]> = {};

    for (const { tablename } of tables.rows) {
        const rows = await pool.query<{ row: string }>(
            `select t::text as row from "public"."${tablename}" t order by 1`
        );
        snapshot[tablename] = rows.rows.map(({ row }) => row);
    }

    return snapshot;
};

const signedDir = () => path.join(root, "data", "signed-contracts");

const snapshotFiles = async () => {
    const names = (await fs.promises.readdir(signedDir())).sort();

    return Promise.all(
        names.map(async (name) => [name, (await fs.promises.readFile(path.join(signedDir(), name))).toString("hex")])
    );
};

const seed = async () => {
    const customer = await insertCustomer({ firstName: "Niccolò 🧪", city: "Forlì\u2028Cesena" });
    await insertLabIntervention({ customerId: customer.id, note: nastyText, problem: nastyText });
    const contract: typeof contractTable.$inferSelect = await insertContract({
        customerId: customer.id,
        note: nastyText,
    });
    const file = await stageSignedContractFile(contract.id, Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 255, 13, 10]));
    await file.commit();

    return customer;
};

/** Cambia e cancella dati e file, per vedere che cosa riporta il ripristino. */
const alterData = async () => {
    await pool.query("delete from intervention");
    await pool.query("update customer set first_name = 'alterato'");
    await insertCustomer({ firstName: "Arrivato dopo il backup" });
    await fs.promises.rm(signedDir(), { recursive: true, force: true });
    await fs.promises.mkdir(signedDir(), { recursive: true });
    await fs.promises.writeFile(path.join(signedDir(), "999.pdf"), "estraneo");
};

// Un minuto indietro: una copia di sicurezza fatta dal ripristino nello stesso secondo non deve
// avere lo stesso nome dell'archivio da ripristinare.
const createArchive = async () => {
    const archivePath = buildArchiveFilePath("backups", new Date(Date.now() - 60_000));
    await createBackupArchive(archivePath);

    return archivePath;
};

describe.skipIf(skip)("backup e ripristino con pg_dump, psql e tar veri", () => {
    beforeAll(() => {
        // In CI non si salta: un test che non gira darebbe il verde senza aver provato nulla.
        expect(missingTools).toEqual([]);
        expect(spawnSync("pg_dump", ["--version"]).status).toBe(0);
    });

    it("riporta righe e file identici a quelli salvati", { timeout: 120_000 }, async () => {
        await seed();
        const rows = await snapshotDatabase();
        const files = await snapshotFiles();
        const archivePath = await createArchive();

        await alterData();
        await restoreBackupFromExisting(path.basename(archivePath), true);

        const restored = await snapshotDatabase();
        expect(restored).toEqual(rows);
        expect(restored.intervention).toHaveLength(1);
        const note = await pool.query<{ note: string }>("select note from intervention");
        expect(note.rows[0]?.note).toBe(nastyText);
        expect(await snapshotFiles()).toEqual(files);
    });

    describe("con un dump rovinato a metà", () => {
        const dumpOfSeed = async () => {
            await seed();
            const archivePath = await createArchive();
            const workDir = await fs.promises.mkdtemp(path.join(root, "rotto-"));
            const plainPath = path.join(workDir, "archive.tar.gz");
            await decryptArchiveFile(archivePath, plainPath);
            await runTar(["-xzf", plainPath, "-C", workDir]);

            return fs.promises.readFile(path.join(workDir, "dump.sql"), "utf8");
        };

        it.each([
            [
                "un comando SQL non valido",
                (dump: string) => {
                    const at = dump.indexOf("\nCOPY ", Math.floor(dump.length / 2));
                    expect(at).toBeGreaterThan(0);
                    return `${dump.slice(0, at)}\nQUESTO NON E SQL;${dump.slice(at)}`;
                },
            ],
            ["il file troncato", (dump: string) => dump.slice(0, Math.floor(dump.length / 2))],
        ])("%s fa fallire il ripristino e lascia i dati di prima", { timeout: 120_000 }, async (_caso, breakDump) => {
            const broken = breakDump(await dumpOfSeed());
            await alterData();
            const rows = await snapshotDatabase();
            const files = await snapshotFiles();

            await expect(restoreBackupFromUpload(Buffer.from(broken), "rotto.sql", true)).rejects.toThrow();

            expect(await snapshotDatabase()).toEqual(rows);
            expect(await snapshotFiles()).toEqual(files);
        });
    });
});
