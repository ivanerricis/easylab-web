/**
 * Prova di un backup: lo si apre e lo si carica per davvero, ma in un database temporaneo che alla
 * fine si cancella. I dati in uso non vengono toccati e l'app continua a funzionare.
 *
 * Parte dal pulsante in Impostazioni → Backup e, da sola, una volta al mese sul backup più recente.
 * Una prova fallita manda una notifica e un'email in ogni caso: l'interruttore dell'email dei
 * backup automatici è spento di serie, e un backup che non si ripristina va saputo subito.
 */
import fs from "node:fs";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { pool } from "../db";
import { BackupManagerError } from "./backupError";
import { getBackupDumpPath, isArchiveFileName, listBackupDumps, settingsDir } from "./backupFiles";
import { assertNoOperationInProgress, beginRestoreTest, endRestoreTest } from "./backupLock";
import { sendBackupFailureEmail } from "./backupManager";
import { databaseUrlFor, loadSqlDump } from "./backupProcess";
import { isEncryptedBackup, prepareRestoreSource } from "./backupRestore";
import { loadState, persistState, type BackupSettingsState, type RestoreTestRecord } from "./backupState";
import { recordNotification } from "./notificationManager";
import { writeRestrictedSql } from "./restoreSql";
import { getUpdateStatus } from "./updateManager";

export type RestoreTestPhase = "open" | "load" | "check";

export type RestoreTestRun = {
    /** Cresce a ogni prova: la pagina riconosce la propria anche se ne parte un'altra. */
    id: number;
    fileName: string;
    status: "running" | "success" | "failed";
    phase: RestoreTestPhase;
    error: string | null;
    customers: number | null;
    interventions: number | null;
};

const databaseSuffix = "_restore_test";
// PostgreSQL tronca i nomi oltre i 63 byte: troncato, il nome potrebbe essere quello vero.
const maxDatabaseNameBytes = 63;

const quoteIdentifier = (name: string) => `"${name.replaceAll('"', '""')}"`;

/** Il database temporaneo, dal nome di quello a cui l'app è collegata. */
const getTestDatabaseName = async () => {
    const { rows } = await pool.query<{ name: string }>("select current_database() as name");
    const name = `${rows[0].name}${databaseSuffix}`;

    if (Buffer.byteLength(name) > maxDatabaseNameBytes) {
        throw new BackupManagerError("Il nome del database è troppo lungo per crearne uno di prova", 500);
    }

    return name;
};

// Il nome fisso serve qui: un database lasciato da un arresto a metà prova ha una copia dei dati, e
// si riconosce senza doverne ricordare il nome.
const dropTestDatabase = async (name: string) => {
    await pool.query(`DROP DATABASE IF EXISTS ${quoteIdentifier(name)} WITH (FORCE)`);
};

const freeSpaceMargin = 1024 ** 3;

/**
 * Riempire il disco fermerebbe il PostgreSQL vero. Il database di prova occupa quanto quello di
 * adesso, il dump estratto due volte altrettanto, l'archivio due volte la sua dimensione. Si guarda
 * il disco di `data/`: nell'installazione normale è lo stesso del database.
 */
const assertFreeSpace = async (archivePath: string) => {
    const { rows } = await pool.query<{ size: string }>("select pg_database_size(current_database()) as size");
    const { size: archiveSize } = await fs.promises.stat(archivePath);
    const disk = await fs.promises.statfs(settingsDir);
    const required = Number(rows[0].size) * 3 + archiveSize * 2 + freeSpaceMargin;

    if (disk.bavail * disk.bsize < required) {
        const gigabytes = (required / 1024 ** 3).toFixed(1).replace(".", ",");
        throw new BackupManagerError(`Spazio su disco insufficiente per la prova: servono ${gigabytes} GB liberi`, 507);
    }
};

/**
 * Solo la riga dell'errore di PostgreSQL: le altre (`CONTEXT`, `DETAIL`) riportano righe del dump,
 * cioè dati dei clienti, che non devono finire in un'email o in una notifica.
 */
const summarizeSqlError = (error: unknown) => {
    const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
    const message = cause instanceof Error ? cause.message : "";
    const line = /(?:ERROR|FATAL|PANIC):\s+(.+)/.exec(message)?.[1] ?? message.split("\n")[0];

    return line.trim() || "errore sconosciuto";
};

const failWith = (prefix: string) => (error: unknown) => {
    throw new BackupManagerError(`${prefix}: ${summarizeSqlError(error)}`, 500);
};

const loadIntoTestDatabase = async (sqlPath: string, onPhase: (phase: RestoreTestPhase) => void) => {
    const name = await getTestDatabaseName();
    await dropTestDatabase(name);
    await pool
        .query(`CREATE DATABASE ${quoteIdentifier(name)} TEMPLATE template0`)
        .catch(failWith("Impossibile creare il database di prova"));

    let testPool: Pool | null = null;

    try {
        onPhase("load");
        await loadSqlDump(sqlPath, true, name).catch(failWith("Il backup non si carica nel database"));

        onPhase("check");
        testPool = new Pool({
            connectionString: databaseUrlFor(name),
            connectionTimeoutMillis: 30 * 1000,
            statement_timeout: 5 * 60 * 1000,
        });
        testPool.on("error", (error) => console.error(`Database di prova: connessione persa: ${error.message}`));

        // Come in un ripristino: il backup può venire da una versione più vecchia dell'app.
        await migrate(drizzle(testPool), { migrationsFolder: path.resolve("drizzle") }).catch(
            failWith("Il backup non si aggiorna a questa versione dell'app")
        );

        const counts = await testPool
            .query<{ users: number; customers: number; interventions: number }>(
                `select (select count(*)::int from "user") as users,
                        (select count(*)::int from customer) as customers,
                        (select count(*)::int from intervention) as interventions`
            )
            .catch(failWith("I dati del backup non si leggono"));
        const { users, customers, interventions } = counts.rows[0];

        // Un'installazione ha sempre almeno un utente: senza, dopo il ripristino non si entra.
        if (users === 0) {
            throw new BackupManagerError("Il backup si carica, ma non contiene nessun utente", 500);
        }

        return { customers, interventions };
    } finally {
        await testPool?.end().catch(() => {});
        await dropTestDatabase(name).catch((error: unknown) =>
            console.error("Database di prova non eliminato (si riprova all'avvio):", summarizeSqlError(error))
        );
    }
};

const testBackup = async (filePath: string, fileName: string, onPhase: (phase: RestoreTestPhase) => void) => {
    // Il dump gira con l'utente del database, che può tutto: si carica solo ciò che la cifratura
    // garantisce scritto da questo programma. Vedi `performRestore`.
    if (!(await isEncryptedBackup(filePath, fileName))) {
        throw new BackupManagerError("Questo backup non è cifrato: si possono provare solo quelli cifrati", 400);
    }

    await assertFreeSpace(filePath);
    const source = await prepareRestoreSource(filePath, fileName);
    let sqlDir: string | null = null;

    try {
        sqlDir = await fs.promises.mkdtemp(path.join(settingsDir, "tmp-sql-"));
        const sqlPath = path.join(sqlDir, "restore.sql");
        await writeRestrictedSql(source.sqlPath, sqlPath);

        return await loadIntoTestDatabase(sqlPath, onPhase);
    } finally {
        await source.cleanup();

        if (sqlDir) {
            await fs.promises.rm(sqlDir, { recursive: true, force: true }).catch(() => {});
        }
    }
};

/** Il primo del mese dopo `reference`, alle 4: dopo il backup notturno, che di serie è alle 2. */
export const computeNextRestoreTestAt = (reference: Date) =>
    new Date(reference.getFullYear(), reference.getMonth() + 1, 1, 4, 0, 0, 0).toISOString();

// Sullo stato di adesso, non su uno letto prima: nel frattempo qualcuno può aver salvato le impostazioni.
const saveTest = async (changes: Partial<Pick<BackupSettingsState, "restoreTest" | "nextRestoreTestAt">>) => {
    await persistState(Object.assign(await loadState(), changes));
};

const reportFailure = async (test: RestoreTestRecord) => {
    const title = "Prova del backup non riuscita";
    const message = `${test.fileName}: ${test.error}`;

    // Non lancia mai. Senza await: l'invio può durare diversi secondi.
    void sendBackupFailureEmail(
        title,
        `${message}\n\nI dati in uso non sono stati toccati. Fai un nuovo backup da Impostazioni → Backup e provalo.`
    );
    await recordNotification({
        dedupeKey: "backup:restore-test-failed",
        title,
        message,
        link: "/settings?section=backup",
        severity: "warning",
    });
};

let currentRun: RestoreTestRun | null = null;
let lastRunId = 0;

export const getRestoreTestRun = () => currentRun;

/** La prova vera e propria, con il lock già preso da chi chiama. Non lancia: l'esito è in `run`. */
const execute = async (run: RestoreTestRun, filePath: string, origin: RestoreTestRecord["origin"]) => {
    const record: RestoreTestRecord = {
        at: new Date().toISOString(),
        fileName: run.fileName,
        origin,
        status: "running",
        error: null,
        customers: null,
        interventions: null,
    };

    try {
        // Scritta prima di cominciare: se il server si ferma a metà, all'avvio si sa e lo si dice.
        await saveTest({
            restoreTest: { ...record },
            ...(origin === "auto" ? { nextRestoreTestAt: computeNextRestoreTestAt(new Date()) } : {}),
        });
        const counts = await testBackup(filePath, run.fileName, (phase) => {
            run.phase = phase;
        });
        Object.assign(record, counts, { status: "success" });
    } catch (error) {
        record.status = "failed";
        record.error = error instanceof Error ? error.message : "Errore durante la prova del backup";
        console.error(`Prova del backup ${run.fileName} non riuscita:`, record.error);
        await reportFailure(record);
    }

    try {
        await saveTest({ restoreTest: record });
    } catch (error) {
        console.error("Esito della prova del backup non registrato:", error);
    } finally {
        endRestoreTest();
        // Per ultimo: chi legge un esito deve trovarlo completo, e il lock già libero.
        run.error = record.error;
        run.customers = record.customers;
        run.interventions = record.interventions;
        run.status = record.status;
    }
};

const begin = (fileName: string, filePath: string, origin: RestoreTestRecord["origin"]) => {
    // Nessun `await` fra il controllo e il lock: due richieste non devono passare entrambe.
    assertNoOperationInProgress();
    beginRestoreTest();
    lastRunId += 1;
    const run: RestoreTestRun = {
        id: lastRunId,
        fileName,
        status: "running",
        phase: "open",
        error: null,
        customers: null,
        interventions: null,
    };
    currentRun = run;

    return { run, done: execute(run, filePath, origin) };
};

/** Il pulsante: la prova gira in background e la pagina ne segue le fasi con `getRestoreTestRun`. */
export const startRestoreTest = async (fileName: string): Promise<RestoreTestRun> => {
    const filePath = await getBackupDumpPath(fileName);

    if ((await getUpdateStatus()).state === "running") {
        throw new BackupManagerError("È in corso un aggiornamento: prova il backup quando è finito", 409);
    }

    return { ...begin(fileName, filePath, "manual").run };
};

const oneDay = 24 * 60 * 60 * 1000;

/** La prova mensile, se è ora. Con un'altra operazione in corso si riprova al giro dopo. */
export const runDueRestoreTest = async (now = new Date()) => {
    const { nextRestoreTestAt } = await loadState();
    const dueAt = nextRestoreTestAt ? new Date(nextRestoreTestAt).getTime() : Number.NaN;

    if (Number.isNaN(dueAt)) {
        await saveTest({ nextRestoreTestAt: computeNextRestoreTestAt(now) });
        return;
    }

    if (now.getTime() < dueAt) {
        return;
    }

    // Uno stato "running" rimasto lì dopo un crash non deve fermare le prove per sempre.
    if (now.getTime() < dueAt + oneDay && (await getUpdateStatus()).state === "running") {
        return;
    }

    const latest = (await listBackupDumps()).find(({ fileName }) => isArchiveFileName(fileName));

    if (!latest) {
        await saveTest({ nextRestoreTestAt: computeNextRestoreTestAt(now) });
        return;
    }

    const filePath = await getBackupDumpPath(latest.fileName);

    try {
        assertNoOperationInProgress();
    } catch {
        return;
    }

    await begin(latest.fileName, filePath, "auto").done;
};

/** All'avvio: toglie il database di una prova interrotta, e la segna come fallita invece che in corso. */
export const recoverInterruptedRestoreTest = async () => {
    await dropTestDatabase(await getTestDatabaseName());
    const { restoreTest } = await loadState();

    if (restoreTest?.status !== "running") {
        return;
    }

    const failed: RestoreTestRecord = {
        ...restoreTest,
        status: "failed",
        error: "La prova si è interrotta perché il server si è riavviato",
    };
    await saveTest({ restoreTest: failed });
    await reportFailure(failed);
};

let schedulerTimer: NodeJS.Timeout | null = null;

export const startRestoreTestScheduler = () => {
    if (schedulerTimer) {
        return;
    }

    // Il lock per tutta la pulizia: una prova avviata nel frattempo perderebbe il suo database.
    beginRestoreTest();
    void recoverInterruptedRestoreTest()
        .catch((error: unknown) => console.error("Pulizia della prova dei backup non riuscita:", error))
        .finally(endRestoreTest);

    schedulerTimer = setInterval(() => {
        void runDueRestoreTest().catch((error: unknown) =>
            console.error("Prova mensile del backup non riuscita:", error)
        );
    }, 60 * 1000);
    schedulerTimer.unref();
};

export const stopRestoreTestScheduler = () => {
    if (schedulerTimer) {
        clearInterval(schedulerTimer);
        schedulerTimer = null;
    }
};

/** Solo per i test: riparte da nessuna prova. */
export const resetRestoreTestRunForTests = () => {
    currentRun = null;
    lastRunId = 0;
};
