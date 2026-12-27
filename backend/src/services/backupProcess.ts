/**
 * Invocazione dei comandi esterni usati dal backup: pg_dump, psql e tar. Tutto ciò che
 * riguarda `spawn`, i codici di uscita e la traduzione degli errori in messaggi per
 * l'utente sta qui.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { BackupManagerError } from "./backupError";
import { encryptArchiveFile } from "./backupCrypto";
import {
    archiveDataEntry,
    archiveDumpEntry,
    backedUpDataEntries,
    partialArchiveScanPattern,
    settingsDir,
} from "./backupFiles";

// Larghissimo di proposito: serve solo a non tenere il lock dei backup per sempre se un
// processo si blocca.
const processTimeoutMs = 2 * 60 * 60 * 1000;

const parseDatabaseUrl = () => {
    const databaseUrl = process.env.DATABASE_URL;

    if (!databaseUrl) {
        throw new BackupManagerError("Variabile DATABASE_URL non configurata", 500);
    }

    let parsed: URL;

    try {
        parsed = new URL(databaseUrl);
    } catch {
        throw new BackupManagerError("DATABASE_URL non valida", 500);
    }

    const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));

    if (!databaseName) {
        throw new BackupManagerError("Nome database mancante in DATABASE_URL", 500);
    }

    return {
        host: parsed.hostname,
        port: parsed.port || "5432",
        user: decodeURIComponent(parsed.username),
        password: decodeURIComponent(parsed.password),
        databaseName,
    };
};

/** `DATABASE_URL` con un altro database, sullo stesso server: quello della prova dei backup. */
export const databaseUrlFor = (databaseName: string) => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    url.pathname = `/${encodeURIComponent(databaseName)}`;
    return url.toString();
};

export const runPgDump = async (outputPath: string) => {
    const { host, port, user, password, databaseName } = parseDatabaseUrl();

    const args = [
        "--no-owner",
        "--no-privileges",
        "--format=plain",
        "--encoding=UTF8",
        "-h",
        host,
        "-p",
        port,
        "-U",
        user,
        "-d",
        databaseName,
        "-f",
        outputPath,
    ];

    const env = {
        ...process.env,
        PGPASSWORD: password,
    };

    await new Promise<void>((resolve, reject) => {
        const child = spawn("pg_dump", args, { env, timeout: processTimeoutMs });
        let stderr = "";

        child.stderr.on("data", (chunk) => {
            stderr += chunk.toString();
        });

        child.on("error", (error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                reject(new BackupManagerError("pg_dump non trovato. Installa postgresql-client nel backend", 500));
                return;
            }

            reject(new BackupManagerError(`Errore avvio pg_dump: ${error.message}`, 500));
        });

        child.on("close", (code) => {
            if (code === 0) {
                resolve();
                return;
            }

            const fallback =
                code === null ? "pg_dump interrotto (tempo massimo superato)" : `pg_dump terminato con codice ${code}`;
            const message = stderr.trim() || fallback;
            reject(new BackupManagerError(message, 500));
        });
    });
};

/** Esegue tar e restituisce il suo stdout: serve all'elenco (`-tv`) dell'archivio da ripristinare. */
export const runTar = async (args: string[]) =>
    new Promise<string>((resolve, reject) => {
        const child = spawn("tar", args, { timeout: processTimeoutMs });
        let stderr = "";
        let stdout = "";

        child.stdout.on("data", (chunk) => {
            stdout += chunk.toString();
        });

        child.stderr.on("data", (chunk) => {
            stderr += chunk.toString();
        });

        child.on("error", (error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                reject(new BackupManagerError("tar non trovato nel container backend", 500));
                return;
            }

            reject(new BackupManagerError(`Errore avvio tar: ${error.message}`, 500));
        });

        child.on("close", (code) => {
            if (code === 0) {
                resolve(stdout);
                return;
            }

            const fallback =
                code === null ? "tar interrotto (tempo massimo superato)" : `tar terminato con codice ${code}`;
            reject(new BackupManagerError(stderr.trim() || fallback, 500));
        });
    });

// pg_dump chiude il file con questo commento, seguito al più da altri commenti, righe vuote e
// `\unrestrict` (dalla 16.10): se manca, il dump è troncato.
const completedDumpPattern = /\n-- PostgreSQL database dump complete\r?\n(?:(?:--|\\unrestrict )[^\n]*\n|\r?\n)*$/;

const assertDumpComplete = async (dumpPath: string) => {
    const fh = await fs.promises.open(dumpPath, "r");

    try {
        const { size } = await fh.stat();
        const tail = Buffer.alloc(Math.min(size, 4096));
        await fh.read(tail, 0, tail.length, size - tail.length);

        if (!completedDumpPattern.test(tail.toString("utf8"))) {
            throw new BackupManagerError("Il dump del database è incompleto", 500);
        }
    } finally {
        await fh.close();
    }
};

const copyDataEntry = async (entry: string, destination: string) => {
    const source = path.join(settingsDir, entry);

    try {
        await fs.promises.lstat(source);
    } catch (error) {
        // Voce mai creata (es. email mai configurata): l'unico caso da saltare.
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return;
        }

        throw error;
    }

    // Ogni altro errore (permessi, disco pieno) fa fallire il backup: un archivio incompleto non
    // deve risultare riuscito. I `.tmp-*` sono contratti firmati in arrivo, che spariscono con il
    // rename: non vanno copiati.
    const copy = () =>
        fs.promises.cp(source, destination, {
            recursive: true,
            filter: (filePath) => !path.basename(filePath).includes(".tmp-"),
        });

    try {
        await copy();
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw error;
        }

        // Un file eliminato dall'app fra l'elenco e la copia: si rifà da capo, una volta.
        await fs.promises.rm(destination, { recursive: true, force: true });
        await copy();
    }
};

const removeEntries = async (directory: string, matches: (name: string) => boolean | Promise<boolean>) => {
    const names = await fs.promises.readdir(directory).catch(() => [] as string[]);

    for (const name of names) {
        if (await matches(name)) {
            await fs.promises.rm(path.join(directory, name), { recursive: true, force: true }).catch(() => {});
        }
    }
};

let runningArchives = 0;

// Un backup può girare anche in un altro processo (`create-backup-archive.js`, lanciato
// dall'aggiornamento in un container a parte), che il contatore qui sopra non vede: si tocca solo
// ciò che non cambia da molto più di quanto possa durare un backup. Il margine è largo perché la
// data di una cartella non si muove mentre un file al suo interno cresce.
export const leftoverAgeMs = 24 * 60 * 60 * 1000;

// Residui di un arresto a metà backup: le cartelle di staging contengono il dump in chiaro.
const removeLeftovers = async (outputDir: string) => {
    if (runningArchives > 1) {
        return;
    }

    const isOld = async (filePath: string) => {
        const stat = await fs.promises.stat(filePath).catch(() => null);
        return stat !== null && stat.mtimeMs < Date.now() - leftoverAgeMs;
    };

    await removeEntries(
        settingsDir,
        // `.tmp-`: una scrittura di `writeFileAtomically` interrotta da uno spegnimento.
        async (name) =>
            (name.startsWith("tmp-backup-") || name.includes(".tmp-")) && (await isOld(path.join(settingsDir, name)))
    );
    await removeEntries(
        outputDir,
        async (name) => name.match(partialArchiveScanPattern)?.[0] === name && (await isOld(path.join(outputDir, name)))
    );
};

// Assembla dump + impostazioni in una cartella temporanea, la comprime e cifra il
// risultato. Il tar intermedio (in chiaro) resta dentro `stagingDir` e non arriva mai a
// destinazione: solo l'archivio cifrato, prodotto da `encryptArchiveFile` (che lo verifica e
// solo allora gli dà il nome finale), finisce in `archivePath`.
export const createBackupArchive = async (archivePath: string, onPhase?: (phase: "export" | "archive") => void) => {
    const stagingDir = path.join(settingsDir, `tmp-backup-${Date.now()}`);
    const stagingDataDir = path.join(stagingDir, archiveDataEntry);
    const dumpPath = path.join(stagingDir, archiveDumpEntry);
    const plainArchivePath = path.join(stagingDir, "archive.tar.gz");

    runningArchives++;

    try {
        await removeLeftovers(path.dirname(archivePath));
        await fs.promises.mkdir(stagingDataDir, { recursive: true });
        onPhase?.("export");
        await runPgDump(dumpPath);
        await assertDumpComplete(dumpPath);

        for (const entry of backedUpDataEntries) {
            await copyDataEntry(entry, path.join(stagingDataDir, entry));
        }

        onPhase?.("archive");
        await runTar(["-czf", plainArchivePath, "-C", stagingDir, archiveDumpEntry, archiveDataEntry]);

        // L'archivio si rilegge per intero: deve decomprimersi e contenere dump e dati.
        const entries = (await runTar(["-tzf", plainArchivePath])).split(/\r?\n/);

        if (!entries.includes(archiveDumpEntry) || !entries.includes(`${archiveDataEntry}/`)) {
            throw new BackupManagerError("Archivio di backup incompleto: mancano il dump o i dati", 500);
        }

        await fs.promises.mkdir(path.dirname(archivePath), { recursive: true });
        await encryptArchiveFile(plainArchivePath, archivePath);
    } finally {
        runningArchives--;
        await fs.promises.rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    }
};

/** Senza `targetDatabase` lavora su quello dell'app. */
export const runPsql = async (args: string[], targetDatabase?: string) => {
    const { host, port, user, password, databaseName } = parseDatabaseUrl();
    const target = targetDatabase ?? databaseName;

    const fullArgs = ["-h", host, "-p", port, "-U", user, "-d", target, "-v", "ON_ERROR_STOP=1", ...args];

    const env = {
        ...process.env,
        PGPASSWORD: password,
    };

    await new Promise<void>((resolve, reject) => {
        const child = spawn("psql", fullArgs, { env, timeout: processTimeoutMs });
        let stderr = "";

        child.stderr.on("data", (chunk) => {
            stderr += chunk.toString();
        });

        child.on("error", (error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") {
                reject(new BackupManagerError("psql non trovato. Installa postgresql-client nel backend", 500));
                return;
            }

            reject(new BackupManagerError(`Errore avvio psql: ${error.message}`, 500));
        });

        child.on("close", (code) => {
            if (code === 0) {
                resolve();
                return;
            }

            const fallback =
                code === null ? "psql interrotto (tempo massimo superato)" : `psql terminato con codice ${code}`;
            const message = stderr.trim() || fallback;
            reject(new BackupManagerError(message, 500));
        });
    });
};

// Il dump include anche lo schema "drizzle" (tracking migrazioni di drizzle-orm), che il
// container backend ricrea ad ogni avvio: va svuotato anche lui, non solo "public".
// Senza alzare `client_min_messages`, le decine di righe di NOTICE del DROP ... CASCADE finivano
// davanti all'errore vero nel messaggio di un ripristino fallito.
const resetSchemaSql =
    "SET LOCAL client_min_messages = warning; DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO public;";

/**
 * Carica il dump, svuotando prima gli schemi se richiesto, in una transazione sola: a un errore
 * psql annulla tutto, e il database resta com'era invece che vuoto o a metà.
 */
export const loadSqlDump = async (sqlPath: string, resetSchema: boolean, targetDatabase?: string) => {
    await runPsql(
        ["--single-transaction", ...(resetSchema ? ["-c", resetSchemaSql] : []), "-f", sqlPath],
        targetDatabase
    );
};
