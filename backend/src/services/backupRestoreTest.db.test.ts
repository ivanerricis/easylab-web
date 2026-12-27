/**
 * La prova di un backup con i programmi veri (pg_dump, psql, tar) sul Postgres dei test: deve
 * riconoscere un backup buono e uno rotto, non toccare i dati in uso e non lasciare nulla in giro.
 *
 * Servono pg_dump, psql e tar. Dove mancano i test si saltano, tranne in CI, dove falliscono.
 */
import fs from "node:fs";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "../db";
import { insertCustomer, insertLabIntervention, insertUser } from "../test/db/fixtures";

// Come in backupRoundtrip.db.test.ts: `process.cwd()` punta a una cartella temporanea da prima
// degli import, per non toccare data/ e backups/ veri.
const { root, cwdSpy, missingTools } = vi.hoisted(() => {
    const nodeFs = process.getBuiltinModule("node:fs");
    const nodeOs = process.getBuiltinModule("node:os");
    const nodePath = process.getBuiltinModule("node:path");
    const { spawnSync: run } = process.getBuiltinModule("node:child_process");
    const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "backup-restore-test-"));

    nodeFs.cpSync(nodePath.resolve("drizzle"), nodePath.join(dir, "drizzle"), { recursive: true });

    return {
        root: dir,
        cwdSpy: vi.spyOn(process, "cwd").mockReturnValue(dir),
        missingTools: ["pg_dump", "psql", "tar"].filter((tool) => run(tool, ["--version"]).status !== 0),
    };
});

const sendAlertEmail = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("./alertEmail", () => ({ sendAlertEmail }));

import { decryptArchiveFile, encryptArchiveFile } from "./backupCrypto";
import { buildArchiveFilePath } from "./backupFiles";
import { isRestoreTestInProgress } from "./backupLock";
import { createBackupArchive, runTar } from "./backupProcess";
import { getRestoreTestRun, recoverInterruptedRestoreTest, startRestoreTest } from "./backupRestoreTest";
import { loadState, persistState } from "./backupState";

const skip = missingTools.length > 0 && !process.env.CI;

if (skip) {
    console.warn(`Test della prova dei backup saltato: manca ${missingTools.join(", ")} in questa macchina.`);
}

afterAll(async () => {
    cwdSpy.mockRestore();
    await fs.promises.rm(root, { recursive: true, force: true });
});

beforeEach(() => {
    sendAlertEmail.mockClear();
});

/** Ogni riga di ogni tabella, tranne le notifiche: una prova fallita ne aggiunge una apposta. */
const snapshotDatabase = async () => {
    const tables = await pool.query<{ tablename: string }>(
        "select tablename from pg_tables where schemaname = 'public' and tablename <> 'notification' order by tablename"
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

const testDatabases = async () => {
    const { rows } = await pool.query<{ datname: string }>(
        "select datname from pg_database where datname = current_database() || '_restore_test'"
    );
    return rows.map(({ datname }) => datname);
};

const temporaryFiles = async () =>
    (await fs.promises.readdir(path.join(root, "data"))).filter((name) => name.startsWith("tmp-"));

let archiveCount = 0;

const createArchive = async () => {
    archiveCount += 1;
    const archivePath = buildArchiveFilePath("backups", new Date(Date.now() - archiveCount * 60_000));
    await createBackupArchive(archivePath);
    return archivePath;
};

/** Riscrive il dump dentro un archivio, che resta cifrato con la chiave giusta. */
const rewriteDump = async (archivePath: string, change: (dump: string) => string) => {
    const workDir = await fs.promises.mkdtemp(path.join(root, "riscritto-"));
    const plainPath = path.join(workDir, "archive.tar.gz");
    await decryptArchiveFile(archivePath, plainPath);
    await runTar(["-xzf", plainPath, "-C", workDir]);
    const dumpPath = path.join(workDir, "dump.sql");
    await fs.promises.writeFile(dumpPath, change(await fs.promises.readFile(dumpPath, "utf8")));
    await fs.promises.rm(plainPath);
    await runTar(["-czf", plainPath, "-C", workDir, "dump.sql", "data"]);
    await fs.promises.rm(archivePath);
    await encryptArchiveFile(plainPath, archivePath);
};

const runTest = async (archivePath: string) => {
    await startRestoreTest(path.basename(archivePath));
    await vi.waitFor(() => expect(getRestoreTestRun()?.status).not.toBe("running"), { timeout: 60_000, interval: 50 });
    return getRestoreTestRun()!;
};

const expectNothingLeft = async () => {
    expect(await testDatabases()).toEqual([]);
    expect(await temporaryFiles()).toEqual([]);
    expect(isRestoreTestInProgress()).toBe(false);
};

describe.skipIf(skip)("prova di un backup con pg_dump, psql e tar veri", { timeout: 120_000 }, () => {
    it("un backup buono riesce, conta i dati del backup e non tocca quelli in uso", async () => {
        expect(missingTools).toEqual([]);
        await insertUser();
        const customer = await insertCustomer();
        await insertLabIntervention({ customerId: customer.id });
        const archivePath = await createArchive();
        // Arrivato dopo: i conteggi devono essere quelli del backup, non dei dati in uso.
        await insertCustomer({ firstName: "Dopo" });
        const rows = await snapshotDatabase();

        expect(await runTest(archivePath)).toMatchObject({ status: "success", customers: 1, interventions: 1 });

        expect(await snapshotDatabase()).toEqual(rows);
        await expectNothingLeft();
        expect((await loadState()).restoreTest).toMatchObject({ status: "success", origin: "manual", customers: 1 });
        expect(sendAlertEmail).not.toHaveBeenCalled();
    });

    it("un backup rotto fallisce, avvisa via email anche con l'avviso spento e non cita i dati", async () => {
        await insertUser();
        await insertCustomer({ firstName: "Riservato" });
        const archivePath = await createArchive();
        // Una riga in più con lo stesso id: psql la riporta per intero nel suo errore.
        await rewriteDump(archivePath, (dump) => dump.replace(/(COPY public\.customer [^\n]*\n)([^\n]*\n)/, "$1$2$2"));
        const rows = await snapshotDatabase();
        expect((await loadState()).notifyEmailOnFailure).toBe(false);

        const run = await runTest(archivePath);

        expect(run.status).toBe("failed");
        expect(run.error).toMatch(/^Il backup non si carica nel database: .*customer_pkey/);
        expect(await snapshotDatabase()).toEqual(rows);
        await expectNothingLeft();
        await vi.waitFor(() => expect(sendAlertEmail).toHaveBeenCalledOnce());
        const { subject, text } = sendAlertEmail.mock.calls[0][0] as { subject: string; text: string };
        expect(subject).toContain("Prova del backup non riuscita");
        expect(text).toContain(path.basename(archivePath));
        expect(text).not.toContain("Riservato");
        const { rows: notifications } = await pool.query("select title from notification");
        expect(notifications).toEqual([{ title: "Prova del backup non riuscita" }]);
    });

    it("un backup senza utenti fallisce", async () => {
        expect(await runTest(await createArchive())).toMatchObject({
            status: "failed",
            error: "Il backup si carica, ma non contiene nessun utente",
        });
    });

    it("un backup di una versione più vecchia passa dalle migrazioni, solo nel database di prova", async () => {
        await insertUser();
        // Lo stato di prima della 0076, l'ultima che crea soltanto una tabella.
        const { rows: applied } = await pool.query<{ id: number; created_at: string }>(
            "select id, created_at from drizzle.__drizzle_migrations order by created_at desc limit 1"
        );
        await pool.query("drop table email_log");
        await pool.query("delete from drizzle.__drizzle_migrations where id = $1", [applied[0].id]);

        try {
            expect(await runTest(await createArchive())).toMatchObject({ status: "success" });
            const { rows } = await pool.query("select to_regclass('public.email_log') as name");
            expect(rows).toEqual([{ name: null }]);
        } finally {
            await migrate(drizzle(pool), { migrationsFolder: path.join(root, "drizzle") });
        }
    });

    it("rifiuta un backup non cifrato", async () => {
        const archivePath = await createArchive();
        const plainPath = `${archivePath}.chiaro`;
        await decryptArchiveFile(archivePath, plainPath);
        await fs.promises.rename(plainPath, archivePath);

        expect(await runTest(archivePath)).toMatchObject({
            status: "failed",
            error: expect.stringContaining("non è cifrato") as string,
        });
    });

    it("dopo un riavvio a metà elimina il database rimasto e segna la prova come fallita", async () => {
        const { rows } = await pool.query<{ name: string }>("select current_database() as name");
        await pool.query(`CREATE DATABASE "${rows[0].name}_restore_test"`);
        await persistState({
            ...(await loadState()),
            restoreTest: {
                at: "2026-12-27T03:00:00.000Z",
                fileName: "db-backup-20261227-020000.tar.gz",
                origin: "auto",
                status: "running",
                error: null,
                customers: null,
                interventions: null,
            },
        });

        await recoverInterruptedRestoreTest();

        expect(await testDatabases()).toEqual([]);
        expect((await loadState()).restoreTest).toMatchObject({
            status: "failed",
            error: "La prova si è interrotta perché il server si è riavviato",
        });
        expect(sendAlertEmail).toHaveBeenCalledOnce();
    });
});
