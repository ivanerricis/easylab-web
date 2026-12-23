import fs from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BackupManagerError } from "./backupError";
import {
    decodeBackupKeyOverride,
    exportBackupKey,
    getOrCreateBackupKey,
    invalidateBackupKeyCache,
    readPreviousBackupKeys,
    setBackupKey,
} from "./backupKey";

// Cartella temporanea solo di questo file, al posto del `data/` vero: `data/backup.key` lo creano
// e cancellano anche altri file di test in parallelo, e capitava di rileggere la chiave di un altro
// (flaky su CI). `createKeyFile` legge `process.cwd()` quando il modulo viene importato, quindi
// il finto `cwd` deve essere pronto prima degli import: `vi.hoisted` gira prima di tutti.
const { tempDir, cwdSpy } = vi.hoisted(() => {
    const nodeFs = process.getBuiltinModule("node:fs");
    const nodeOs = process.getBuiltinModule("node:os");
    const nodePath = process.getBuiltinModule("node:path");
    const dir = nodeFs.mkdtempSync(nodePath.join(nodeOs.tmpdir(), "backup-key-test-"));

    return { tempDir: dir, cwdSpy: vi.spyOn(process, "cwd").mockReturnValue(dir) };
});

const keyFilePath = path.join(process.cwd(), "data", "backup.key");
const previousKeysPath = `${keyFilePath}.previous`;

afterAll(async () => {
    cwdSpy.mockRestore();
    await fs.promises.rm(tempDir, { recursive: true, force: true });
});

beforeEach(async () => {
    invalidateBackupKeyCache();
    await fs.promises.rm(previousKeysPath, { force: true });
    await fs.promises.rm(keyFilePath, { force: true });
});

afterEach(async () => {
    invalidateBackupKeyCache();
    await fs.promises.rm(keyFilePath, { force: true });
});

describe("getOrCreateBackupKey", () => {
    it("genera una chiave al primo utilizzo e la persiste su disco", async () => {
        const key = await getOrCreateBackupKey();

        expect(key).toHaveLength(32);
        const onDisk = await fs.promises.readFile(keyFilePath, "utf-8");
        expect(Buffer.from(onDisk.trim(), "hex")).toEqual(key);
    });

    it("riusa la stessa chiave a chiamate successive, anche dopo aver svuotato la cache", async () => {
        const first = await getOrCreateBackupKey();
        invalidateBackupKeyCache();
        const second = await getOrCreateBackupKey();

        expect(second).toEqual(first);
    });
});

/**
 * Con `node:fs` finto: nessun file su disco, così si simulano anche gli errori di lettura.
 *
 * Il buco che questi test chiudono: prima un file illeggibile veniva sostituito da una chiave
 * nuova, mai esportata, e la copia custodita dall'admin smetteva di aprire i backup.
 */
describe("getOrCreateBackupKey, file presente ma inutilizzabile", () => {
    const readFile = vi.fn();
    const writeFile = vi.fn();
    const mkdir = vi.fn();

    const loadModule = async () => {
        vi.resetModules();
        vi.doMock("node:fs", () => {
            const promises = { readFile, writeFile, mkdir };
            return { default: { promises }, promises };
        });
        return import("./backupKey.js");
    };

    beforeEach(() => {
        readFile.mockReset();
        writeFile.mockReset().mockResolvedValue(undefined);
        mkdir.mockReset().mockResolvedValue(undefined);
    });

    afterEach(() => {
        vi.doUnmock("node:fs");
        vi.resetModules();
    });

    it("senza una chiave valida dentro fallisce senza sovrascriverlo", async () => {
        readFile.mockResolvedValue("non-una-chiave\n");
        const { getOrCreateBackupKey: load } = await loadModule();

        await expect(load()).rejects.toMatchObject({ statusCode: 500 });
        expect(writeFile).not.toHaveBeenCalled();
    });

    it("con un errore di lettura diverso dal file mancante fallisce senza scrivere niente", async () => {
        readFile.mockRejectedValue(Object.assign(new Error("EACCES"), { code: "EACCES" }));
        const { getOrCreateBackupKey: load } = await loadModule();

        await expect(load()).rejects.toMatchObject({ code: "EACCES" });
        expect(writeFile).not.toHaveBeenCalled();
    });

    it("se il file manca lo crea senza poter scrivere sopra uno comparso nel frattempo", async () => {
        readFile.mockRejectedValue(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
        const { getOrCreateBackupKey: load } = await loadModule();

        await load();

        expect(writeFile).toHaveBeenCalledWith(
            keyFilePath,
            expect.stringMatching(/^[0-9a-f]{64}\n$/),
            expect.objectContaining({ mode: 0o600, flag: "wx" })
        );
    });

    // Due backup (o un backup e un export della chiave) al primo avvio: prima ognuno generava la
    // sua chiave, e la seconda scrittura falliva sul `wx`. Ora condividono la stessa generazione.
    it("due richieste concorrenti al primo avvio ricevono la stessa chiave, scritta una volta", async () => {
        readFile.mockRejectedValue(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
        const { getOrCreateBackupKey: load } = await loadModule();

        const [first, second] = await Promise.all([load(), load()]);

        expect(first.equals(second)).toBe(true);
        expect(writeFile).toHaveBeenCalledTimes(1);
    });
});

describe("exportBackupKey", () => {
    it("restituisce la chiave come stringa esadecimale di 64 caratteri", async () => {
        const hex = await exportBackupKey();

        expect(hex).toMatch(/^[0-9a-f]{64}$/);
    });
});

describe("decodeBackupKeyOverride", () => {
    it("decodifica una chiave esadecimale valida", () => {
        const hex = "ab".repeat(32);

        expect(decodeBackupKeyOverride(hex)).toEqual(Buffer.from(hex, "hex"));
    });

    it("rifiuta una chiave di lunghezza sbagliata", () => {
        expect(() => decodeBackupKeyOverride("ab")).toThrow(BackupManagerError);
    });
});

describe("setBackupKey", () => {
    it("sostituisce la chiave locale e la rende quella usata dalle chiamate successive", async () => {
        await getOrCreateBackupKey();
        const pasted = "cd".repeat(32);

        await setBackupKey(pasted);

        expect(await exportBackupKey()).toBe(pasted);

        invalidateBackupKeyCache();
        expect(await exportBackupKey()).toBe(pasted);
    });

    it("tiene da parte le chiavi sostituite, anche dopo più cambi", async () => {
        const first = await getOrCreateBackupKey();

        expect(await setBackupKey("cd".repeat(32))).toBe(true);
        // La stessa chiave incollata di nuovo non deve aggiungere niente.
        expect(await setBackupKey("cd".repeat(32))).toBe(false);
        await setBackupKey("ef".repeat(32));

        expect(await readPreviousBackupKeys()).toEqual([Buffer.from("cd".repeat(32), "hex"), first]);
    });

    it("senza una chiave prima non crea il file delle precedenti", async () => {
        await setBackupKey("cd".repeat(32));

        expect(await readPreviousBackupKeys()).toEqual([]);
        expect(fs.existsSync(previousKeysPath)).toBe(false);
    });

    it("rifiuta una chiave malformata senza toccare quella salvata", async () => {
        await getOrCreateBackupKey();
        const before = await exportBackupKey();

        await expect(setBackupKey("non-esadecimale")).rejects.toThrow(BackupManagerError);

        expect(await exportBackupKey()).toBe(before);
    });
});
