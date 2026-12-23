import { EventEmitter } from "node:events";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fsPromisesMock = vi.hoisted(() => ({
    mkdir: vi.fn(),
    cp: vi.fn(),
    rm: vi.fn(),
    lstat: vi.fn(),
    open: vi.fn(),
    readdir: vi.fn(),
    stat: vi.fn(),
}));

vi.mock("node:fs", () => ({
    default: { promises: fsPromisesMock },
}));

const spawnMock = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", () => ({ spawn: spawnMock }));

const backupCryptoMock = vi.hoisted(() => ({ encryptArchiveFile: vi.fn() }));

vi.mock("./backupCrypto", () => backupCryptoMock);

import { BackupManagerError } from "./backupError";
import { archiveDataEntry, archiveDumpEntry, backedUpDataEntries } from "./backupFiles";
import { createBackupArchive, loadSqlDump, runPgDump, runPsql, runTar } from "./backupProcess";

// Fake child_process minimale: gli helper usano stdout/stderr + gli eventi error/close.
class FakeChild extends EventEmitter {
    stdout = new EventEmitter();
    stderr = new EventEmitter();
}

// Fa chiudere il processo con successo al giro di eventi successivo, cosi' le chiamate
// sequenziali dentro createBackupArchive (pg_dump poi tar) restano indipendenti.
const autoSucceed = (_command?: string, args: string[] = []) => {
    const child = new FakeChild();
    setImmediate(() => {
        // La rilettura dell'archivio: serve l'elenco delle voci.
        if (args[0] === "-tzf") {
            child.stdout.emit("data", Buffer.from(`${archiveDumpEntry}\n${archiveDataEntry}/\n`));
        }

        child.emit("close", 0);
    });
    return child;
};

/** Il dump che `createBackupArchive` rilegge per controllarne la riga finale. */
const dumpFile = (content: string) => ({
    stat: () => Promise.resolve({ size: Buffer.byteLength(content) }),
    read: (buffer: Buffer, offset: number, length: number, position: number) => {
        Buffer.from(content).copy(buffer, offset, position, position + length);
        return Promise.resolve({ bytesRead: length });
    },
    close: () => Promise.resolve(),
});

const completeDump = "SELECT 1;\n\n--\n-- PostgreSQL database dump complete\n--\n\n\\unrestrict abc\n\n";

const fsError = (code: string) => Object.assign(new Error(code), { code });

const originalDatabaseUrl = process.env.DATABASE_URL;

beforeEach(() => {
    vi.clearAllMocks();
    process.env.DATABASE_URL = "postgres://dbuser:dbpass@dbhost:5433/labdb";
    fsPromisesMock.mkdir.mockResolvedValue(undefined);
    fsPromisesMock.cp.mockResolvedValue(undefined);
    fsPromisesMock.rm.mockResolvedValue(undefined);
    fsPromisesMock.lstat.mockResolvedValue({});
    fsPromisesMock.open.mockResolvedValue(dumpFile(completeDump));
    fsPromisesMock.readdir.mockResolvedValue([]);
    backupCryptoMock.encryptArchiveFile.mockResolvedValue(undefined);
});

afterEach(() => {
    if (originalDatabaseUrl === undefined) {
        delete process.env.DATABASE_URL;
    } else {
        process.env.DATABASE_URL = originalDatabaseUrl;
    }
});

describe("parseDatabaseUrl (via runPgDump)", () => {
    it("rifiuta quando DATABASE_URL non e' configurata", async () => {
        delete process.env.DATABASE_URL;

        await expect(runPgDump("/tmp/out.sql")).rejects.toThrow("Variabile DATABASE_URL non configurata");
        expect(spawnMock).not.toHaveBeenCalled();
    });

    it("rifiuta una DATABASE_URL non parsabile come URL", async () => {
        process.env.DATABASE_URL = "non-una-url";

        await expect(runPgDump("/tmp/out.sql")).rejects.toThrow("DATABASE_URL non valida");
    });

    it("rifiuta una DATABASE_URL senza nome database", async () => {
        process.env.DATABASE_URL = "postgres://dbuser:dbpass@dbhost:5433/";

        await expect(runPgDump("/tmp/out.sql")).rejects.toThrow("Nome database mancante in DATABASE_URL");
    });
});

describe("runPgDump", () => {
    it("risolve quando pg_dump esce con codice 0", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runPgDump("/tmp/out.sql");
        const child = spawnMock.mock.results[0].value as FakeChild;
        child.emit("close", 0);

        await expect(promise).resolves.toBeUndefined();
        expect(spawnMock).toHaveBeenCalledWith(
            "pg_dump",
            expect.arrayContaining(["-h", "dbhost", "-p", "5433", "-U", "dbuser", "-d", "labdb", "-f", "/tmp/out.sql"]),
            expect.objectContaining({ env: expect.objectContaining({ PGPASSWORD: "dbpass" }) })
        );
    });

    it("traduce ENOENT nel messaggio 'pg_dump non trovato'", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runPgDump("/tmp/out.sql");
        const child = spawnMock.mock.results[0].value as FakeChild;
        const error = new Error("spawn pg_dump ENOENT") as NodeJS.ErrnoException;
        error.code = "ENOENT";
        child.emit("error", error);

        await expect(promise).rejects.toThrow("pg_dump non trovato");
    });

    it("usa lo stderr come messaggio quando il codice di uscita non e' 0", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runPgDump("/tmp/out.sql");
        const child = spawnMock.mock.results[0].value as FakeChild;
        child.stderr.emit("data", Buffer.from("connessione rifiutata"));
        child.emit("close", 1);

        await expect(promise).rejects.toThrow("connessione rifiutata");
    });

    it("ripiega sul codice di uscita quando pg_dump non scrive nulla su stderr", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runPgDump("/tmp/out.sql");
        const child = spawnMock.mock.results[0].value as FakeChild;
        child.emit("close", 2);

        await expect(promise).rejects.toThrow("pg_dump terminato con codice 2");
    });
});

describe("runTar", () => {
    it("traduce ENOENT nel messaggio 'tar non trovato'", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runTar(["-czf", "/tmp/a.tar.gz"]);
        const child = spawnMock.mock.results[0].value as FakeChild;
        const error = new Error("spawn tar ENOENT") as NodeJS.ErrnoException;
        error.code = "ENOENT";
        child.emit("error", error);

        await expect(promise).rejects.toThrow("tar non trovato");
    });

    it("risolve con lo stdout di tar quando esce con codice 0", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runTar(["-tvzf", "/tmp/a.tar.gz"]);
        const child = spawnMock.mock.results[0].value as FakeChild;
        child.stdout.emit("data", Buffer.from("-rw-r--r-- 0/0 2 2026-09-15 07:25:17 dump.sql\n"));
        child.emit("close", 0);

        await expect(promise).resolves.toBe("-rw-r--r-- 0/0 2 2026-09-15 07:25:17 dump.sql\n");
    });
});

describe("runPsql / loadSqlDump", () => {
    it("passa host/porta/utente/database e la password via PGPASSWORD", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runPsql(["-f", "/tmp/dump.sql"]);
        const child = spawnMock.mock.results[0].value as FakeChild;
        child.emit("close", 0);
        await promise;

        expect(spawnMock).toHaveBeenCalledWith(
            "psql",
            expect.arrayContaining([
                "-h",
                "dbhost",
                "-U",
                "dbuser",
                "-d",
                "labdb",
                "-v",
                "ON_ERROR_STOP=1",
                "-f",
                "/tmp/dump.sql",
            ]),
            expect.objectContaining({ env: expect.objectContaining({ PGPASSWORD: "dbpass" }) })
        );
    });

    it("traduce ENOENT nel messaggio 'psql non trovato'", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = runPsql(["-c", "select 1"]);
        const child = spawnMock.mock.results[0].value as FakeChild;
        const error = new Error("spawn psql ENOENT") as NodeJS.ErrnoException;
        error.code = "ENOENT";
        child.emit("error", error);

        await expect(promise).rejects.toThrow("psql non trovato");
    });

    // Regressione: drizzle traccia le migrazioni nello schema "drizzle", ricreato a ogni
    // avvio del container. Se il reset dimentica di ripulirlo anche lui, dopo un ripristino
    // drizzle crede che le migrazioni siano gia' applicate e non ricrea lo schema public.
    it("con il reset svuota public e drizzle e carica il file nella stessa transazione", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = loadSqlDump("/tmp/restore.sql", true);
        const child = spawnMock.mock.results[0].value as FakeChild;
        child.emit("close", 0);
        await promise;

        expect(spawnMock).toHaveBeenCalledTimes(1);
        const args = spawnMock.mock.calls[0][1] as string[];
        expect(args.slice(args.indexOf("--single-transaction"))).toEqual([
            "--single-transaction",
            "-c",
            expect.stringMatching(/DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE/),
            "-f",
            "/tmp/restore.sql",
        ]);
    });

    it("senza reset carica solo il file, comunque in una transazione", async () => {
        spawnMock.mockImplementation(() => new FakeChild());

        const promise = loadSqlDump("/tmp/restore.sql", false);
        const child = spawnMock.mock.results[0].value as FakeChild;
        child.emit("close", 0);
        await promise;

        const args = spawnMock.mock.calls[0][1] as string[];
        expect(args.slice(args.indexOf("ON_ERROR_STOP=1") + 1)).toEqual([
            "--single-transaction",
            "-f",
            "/tmp/restore.sql",
        ]);
    });
});

describe("createBackupArchive", () => {
    it("assembla dump e dati in una cartella temporanea, poi la comprime, la cifra e ripulisce lo staging", async () => {
        spawnMock.mockImplementation(autoSucceed);

        const archivePath = path.join("backups", "db-backup-20260729-113813.tar.gz");
        await createBackupArchive(archivePath);

        expect(spawnMock).toHaveBeenCalledTimes(3);
        expect(spawnMock.mock.calls[0][0]).toBe("pg_dump");
        expect(spawnMock.mock.calls[1][0]).toBe("tar");

        // Il tar in chiaro finisce in un file temporaneo dentro lo staging, mai in
        // `archivePath` direttamente: quello lo scrive `encryptArchiveFile`.
        const tarArgs = spawnMock.mock.calls[1][1] as string[];
        expect(tarArgs).toEqual(
            expect.arrayContaining([
                "-czf",
                expect.any(String),
                "-C",
                expect.any(String),
                archiveDumpEntry,
                archiveDataEntry,
            ])
        );
        const plainArchivePath = tarArgs[1];
        expect(plainArchivePath).not.toBe(archivePath);

        expect(backupCryptoMock.encryptArchiveFile).toHaveBeenCalledWith(plainArchivePath, archivePath);

        // Ogni voce configurata viene copiata nella cartella dati di staging.
        expect(fsPromisesMock.cp).toHaveBeenCalledTimes(backedUpDataEntries.length);

        // La cartella temporanea va rimossa sempre, anche quando tutto va bene.
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ recursive: true, force: true })
        );
    });

    it("salta solo le voci dati che non esistono (es. email mai configurata)", async () => {
        spawnMock.mockImplementation(autoSucceed);
        fsPromisesMock.lstat.mockRejectedValue(fsError("ENOENT"));

        await expect(createBackupArchive("/tmp/out.tar.gz")).resolves.toBeUndefined();
        expect(fsPromisesMock.cp).not.toHaveBeenCalled();
    });

    it.each(["EACCES", "ENOSPC"])("fallisce se la copia di una voce esistente dà %s", async (code) => {
        spawnMock.mockImplementation(autoSucceed);
        fsPromisesMock.cp.mockRejectedValueOnce(fsError(code));

        await expect(createBackupArchive("/tmp/out.tar.gz")).rejects.toThrow(code);
        expect(backupCryptoMock.encryptArchiveFile).not.toHaveBeenCalled();
    });

    it("ricopia una volta la voce se un file sparisce durante la copia, poi fallisce", async () => {
        spawnMock.mockImplementation(autoSucceed);
        fsPromisesMock.cp.mockRejectedValueOnce(fsError("ENOENT"));
        await expect(createBackupArchive("/tmp/out.tar.gz")).resolves.toBeUndefined();
        expect(fsPromisesMock.cp).toHaveBeenCalledTimes(backedUpDataEntries.length + 1);

        fsPromisesMock.cp.mockRejectedValueOnce(fsError("ENOENT")).mockRejectedValueOnce(fsError("ENOENT"));
        await expect(createBackupArchive("/tmp/out.tar.gz")).rejects.toThrow("ENOENT");
    });

    it("non copia i contratti firmati ancora in arrivo", async () => {
        spawnMock.mockImplementation(autoSucceed);
        await createBackupArchive("/tmp/out.tar.gz");

        const { filter } = fsPromisesMock.cp.mock.calls[0][2] as { filter: (filePath: string) => boolean };
        expect(filter("data/signed-contracts/12.pdf")).toBe(true);
        expect(filter("data/signed-contracts/12.pdf.tmp-3f2a")).toBe(false);
    });

    it.each(["", "SELECT 1;\n", "\n-- PostgreSQL database dump complete\nCOPY public.x FROM stdin;\n"])(
        "rifiuta un dump senza la riga finale di pg_dump (%j)",
        async (content) => {
            spawnMock.mockImplementation(autoSucceed);
            fsPromisesMock.open.mockResolvedValue(dumpFile(content));

            await expect(createBackupArchive("/tmp/out.tar.gz")).rejects.toThrow("incompleto");
            expect(backupCryptoMock.encryptArchiveFile).not.toHaveBeenCalled();
        }
    );

    it("fallisce se l'archivio riletto non contiene il dump e i dati", async () => {
        spawnMock.mockImplementation(() => autoSucceed());

        await expect(createBackupArchive("/tmp/out.tar.gz")).rejects.toThrow("Archivio di backup incompleto");
        expect(backupCryptoMock.encryptArchiveFile).not.toHaveBeenCalled();
    });

    it("toglie i residui di un arresto: staging con il dump in chiaro e archivi .partial", async () => {
        spawnMock.mockImplementation(autoSucceed);
        // Quelli recenti possono essere di un backup in corso in un altro processo.
        fsPromisesMock.readdir.mockImplementation((directory: string) =>
            Promise.resolve(
                directory === "out"
                    ? [
                          "db-backup-20260101-000000.tar.gz.partial",
                          "db-backup-20260101-010000.tar.gz.partial",
                          "db-backup-20260101-000000.tar.gz",
                      ]
                    : ["tmp-backup-1", "tmp-backup-2", "tmp-restore", "logo"]
            )
        );
        const hoursAgo = (hours: number) => Date.now() - hours * 60 * 60 * 1000;
        fsPromisesMock.stat.mockImplementation((file: string) =>
            // 23 ore: ancora dentro il margine.
            Promise.resolve({ mtimeMs: /-010000|tmp-backup-2/.test(file) ? hoursAgo(23) : hoursAgo(25) })
        );

        await createBackupArchive(path.join("out", "db-backup-20260102-000000.tar.gz"));

        const removed = fsPromisesMock.rm.mock.calls.map((call) => path.basename(call[0] as string));
        expect(removed).toContain("tmp-backup-1");
        expect(removed).toContain("db-backup-20260101-000000.tar.gz.partial");
        expect(removed).not.toContain("db-backup-20260101-000000.tar.gz");
        expect(removed).not.toContain("tmp-restore");
        expect(removed).not.toContain("logo");
        expect(removed).not.toContain("tmp-backup-2");
        expect(removed).not.toContain("db-backup-20260101-010000.tar.gz.partial");
    });

    it("pulisce la cartella temporanea anche se pg_dump fallisce", async () => {
        spawnMock.mockImplementationOnce(() => {
            const child = new FakeChild();
            setImmediate(() => {
                child.stderr.emit("data", Buffer.from("connessione rifiutata"));
                child.emit("close", 1);
            });
            return child;
        });

        await expect(createBackupArchive("/tmp/out.tar.gz")).rejects.toThrow(BackupManagerError);
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(
            expect.any(String),
            expect.objectContaining({ recursive: true, force: true })
        );
        // Il fallimento e' avvenuto prima del passo tar.
        expect(spawnMock).toHaveBeenCalledTimes(1);
    });
});
