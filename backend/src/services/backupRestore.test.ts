import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackupSettingsState } from "./backupState";

const fsPromisesMock = vi.hoisted(() => ({
    mkdir: vi.fn(),
    access: vi.fn(),
    rm: vi.fn(),
    cp: vi.fn(),
    writeFile: vi.fn(),
    unlink: vi.fn(),
    mkdtemp: vi.fn(),
}));

vi.mock("node:fs", () => ({
    default: { promises: fsPromisesMock },
}));

const backupFilesMock = vi.hoisted(() => ({
    archiveDataEntry: "data",
    archiveDumpEntry: "dump.sql",
    backedUpDataEntries: ["email-settings.json", "backup-settings.json", "company-settings.json", "logo"],
    getBackupDumpPath: vi.fn(),
    isArchiveFileName: vi.fn(),
    settingsDir: "/fake/data",
}));

vi.mock("./backupFiles", () => backupFilesMock);

const backupLockMock = vi.hoisted(() => ({
    assertNoOperationInProgress: vi.fn(),
    beginRestore: vi.fn(),
    endRestore: vi.fn(),
}));

vi.mock("./backupLock", () => backupLockMock);

const backupProcessMock = vi.hoisted(() => ({
    resetPublicSchema: vi.fn(),
    runPsql: vi.fn(),
    runTar: vi.fn(),
}));

vi.mock("./backupProcess", () => backupProcessMock);

const backupCryptoMock = vi.hoisted(() => ({
    BackupDecryptAuthError: class extends Error {},
    isEncryptedArchiveFile: vi.fn(),
    decryptArchiveFile: vi.fn(),
}));

vi.mock("./backupCrypto", () => backupCryptoMock);

const backupKeyMock = vi.hoisted(() => ({
    decodeBackupKeyOverride: vi.fn((hex: string) => Buffer.from(hex, "hex")),
    setBackupKey: vi.fn(),
}));

vi.mock("./backupKey", () => backupKeyMock);

const backupStateMock = vi.hoisted(() => ({
    findSecretsToReconfigure: vi.fn(),
    loadState: vi.fn(),
    persistState: vi.fn(),
    toPublicState: vi.fn(),
}));

vi.mock("./backupState", () => backupStateMock);

const archiveSafetyMock = vi.hoisted(() => ({ findUnsafeTarEntry: vi.fn(), findNonPlainEntry: vi.fn() }));
vi.mock("./archiveSafety", () => archiveSafetyMock);

const restoreSqlMock = vi.hoisted(() => ({ writeRestrictedSql: vi.fn() }));
vi.mock("./restoreSql", () => restoreSqlMock);

const companyManagerMock = vi.hoisted(() => ({ getCompanySettings: vi.fn() }));
vi.mock("./companyManager", () => companyManagerMock);

const jsonSettingsStoreMock = vi.hoisted(() => ({ invalidateJsonSettingsCaches: vi.fn() }));
vi.mock("./jsonSettingsStore", () => jsonSettingsStoreMock);

const authManagerMock = vi.hoisted(() => ({ clearUnreadableTwoFactorSecrets: vi.fn() }));
vi.mock("./authManager", () => authManagerMock);

const migratorMock = vi.hoisted(() => ({ migrate: vi.fn() }));
vi.mock("drizzle-orm/node-postgres/migrator", () => migratorMock);

const dbMock = vi.hoisted(() => ({ db: { fake: "db" } }));
vi.mock("../db", () => dbMock);

import { BackupManagerError } from "./backupError";
import { restoreBackupFromExisting, restoreBackupFromUpload } from "./backupRestore";

/** psql non esegue mai il dump originale, ma la sua copia in modalità ristretta (restoreSql.ts). */
const restrictedSqlDir = "/fake/data/tmp-sql-abc";
const restrictedSqlPath = path.join(restrictedSqlDir, "restore.sql");

const makeState = (overrides: Partial<BackupSettingsState> = {}): BackupSettingsState => ({
    autoEnabled: false,
    frequencyDays: 1,
    runAt: "02:00",
    scheduleMode: "days",
    weekdays: [1, 2, 3, 4, 5, 6],
    intervalHours: 2,
    windowStart: "08:00",
    windowEnd: "20:00",
    outputDir: "backups",
    maxBackupsToKeep: 14,
    nextRunAt: null,
    lastRunAt: null,
    lastRunStatus: "idle",
    lastRunOrigin: null,
    lastError: null,
    lastDumpPath: null,
    notifyEmailOnFailure: false,
    alertedFailures: [],
    smbEnabled: false,
    smbHost: "",
    smbShare: "",
    smbPath: "",
    smbDomain: "",
    smbPort: 445,
    smbUsername: "",
    smbPasswordEncrypted: null,
    smbLastRunAt: null,
    smbLastStatus: "idle",
    smbLastError: null,
    lastRestoreAt: null,
    lastRestoreStatus: "idle",
    lastRestoreError: null,
    lastRestoreFileName: null,
    runHistory: [],
    ...overrides,
});

beforeEach(() => {
    // resetAllMocks (non solo clear): diversi test qui sotto mettono in coda un
    // mockReturnValueOnce/mockResolvedValueOnce che, per via di un lock o di un controllo
    // precedente, a volte non viene mai consumato. clearAllMocks lascerebbe quel valore in
    // coda per il test successivo, facendolo fallire in modo non ovvio.
    vi.resetAllMocks();
    backupStateMock.loadState.mockResolvedValue(makeState());
    backupStateMock.persistState.mockResolvedValue(undefined);
    backupStateMock.toPublicState.mockImplementation(async (state: BackupSettingsState) => ({
        ...state,
        smbPasswordSet: Boolean(state.smbPasswordEncrypted),
        restoreSecretsToReconfigure: [],
        emailConfigured: false,
    }));
    backupStateMock.findSecretsToReconfigure.mockResolvedValue([]);
    authManagerMock.clearUnreadableTwoFactorSecrets.mockResolvedValue([]);
    fsPromisesMock.mkdir.mockResolvedValue(undefined);
    fsPromisesMock.rm.mockResolvedValue(undefined);
    fsPromisesMock.cp.mockResolvedValue(undefined);
    fsPromisesMock.writeFile.mockResolvedValue(undefined);
    fsPromisesMock.unlink.mockResolvedValue(undefined);
    // Formato storico o archivio in chiaro: la maggior parte dei test qui sotto non ha
    // nulla a che fare con la cifratura, quindi il default salta subito quel passo.
    backupCryptoMock.isEncryptedArchiveFile.mockResolvedValue(false);
    fsPromisesMock.mkdtemp.mockResolvedValue(restrictedSqlDir);
    archiveSafetyMock.findUnsafeTarEntry.mockReturnValue(null);
    archiveSafetyMock.findNonPlainEntry.mockResolvedValue(null);
    restoreSqlMock.writeRestrictedSql.mockResolvedValue(undefined);
    companyManagerMock.getCompanySettings.mockResolvedValue({ timeZone: "Europe/Rome" });
});

describe("restoreBackupFromExisting", () => {
    it("propaga l'errore di getBackupDumpPath senza acquisire il lock", async () => {
        backupFilesMock.getBackupDumpPath.mockRejectedValueOnce(
            new BackupManagerError("File di dump non trovato", 404)
        );

        await expect(restoreBackupFromExisting("db-dump-20260101-000000.sql", false)).rejects.toThrow(
            "File di dump non trovato"
        );
        expect(backupLockMock.assertNoOperationInProgress).not.toHaveBeenCalled();
        expect(backupLockMock.beginRestore).not.toHaveBeenCalled();
    });

    it("rifiuta se un'altra operazione e' gia' in corso, senza toccare il database", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupLockMock.assertNoOperationInProgress.mockImplementationOnce(() => {
            throw new BackupManagerError("E gia in corso un'operazione sul database", 409);
        });

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", false)).rejects.toThrow(
            BackupManagerError
        );
        expect(backupLockMock.beginRestore).not.toHaveBeenCalled();
        expect(backupProcessMock.runPsql).not.toHaveBeenCalled();
        expect(backupStateMock.persistState).not.toHaveBeenCalled();
    });

    it("ripristina un dump .sql storico senza toccare le impostazioni (nessun archivio da estrarre)", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);

        const result = await restoreBackupFromExisting("db-dump-20260701-020000.sql", false);

        expect(backupLockMock.beginRestore).toHaveBeenCalledTimes(1);
        expect(backupProcessMock.resetPublicSchema).not.toHaveBeenCalled();
        expect(restoreSqlMock.writeRestrictedSql).toHaveBeenCalledWith(
            "/backups/db-dump-20260701-020000.sql",
            restrictedSqlPath
        );
        expect(backupProcessMock.runPsql).toHaveBeenCalledWith(["-f", restrictedSqlPath]);
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(
            restrictedSqlDir,
            expect.objectContaining({ recursive: true, force: true })
        );

        // Formato storico: niente cartella dati, quindi nessuna delle operazioni di
        // restoreDataEntries deve scattare.
        expect(fsPromisesMock.access).not.toHaveBeenCalled();
        expect(fsPromisesMock.cp).not.toHaveBeenCalled();
        expect(jsonSettingsStoreMock.invalidateJsonSettingsCaches).not.toHaveBeenCalled();

        expect(backupStateMock.persistState).toHaveBeenCalledWith(
            expect.objectContaining({
                lastRestoreStatus: "success",
                lastRestoreError: null,
                lastRestoreFileName: "db-dump-20260701-020000.sql",
            })
        );
        expect(backupLockMock.endRestore).toHaveBeenCalledTimes(1);
        expect(result.message).toBe("Ripristino completato con successo");
    });

    it("con resetSchema=true azzera lo schema pubblico prima di eseguire il dump", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.resetPublicSchema.mockResolvedValueOnce(undefined);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);

        await restoreBackupFromExisting("db-dump-20260701-020000.sql", true);

        expect(backupProcessMock.resetPublicSchema).toHaveBeenCalledTimes(1);
        const resetOrder = backupProcessMock.resetPublicSchema.mock.invocationCallOrder[0];
        const psqlOrder = backupProcessMock.runPsql.mock.invocationCallOrder[0];
        expect(resetOrder).toBeLessThan(psqlOrder);
    });

    it("ripristina un archivio: riporta le impostazioni, invalida le cache e segnala i segreti da reinserire", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupProcessMock.runTar.mockResolvedValueOnce(undefined);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);

        // 1a access: dump.sql nell'archivio estratto. Le 4 successive: le voci dati, di cui
        // solo le prime due presenti nell'archivio.
        fsPromisesMock.access
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(new Error("ENOENT"))
            .mockRejectedValueOnce(new Error("ENOENT"));

        const stateAfterRestore = makeState({ smbPasswordEncrypted: "iv:tag:data" });
        backupStateMock.loadState.mockResolvedValueOnce(makeState()).mockResolvedValueOnce(stateAfterRestore);
        backupStateMock.findSecretsToReconfigure.mockResolvedValueOnce(["Password NAS (SMB)"]);

        const result = await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false);

        expect(backupProcessMock.runTar).toHaveBeenCalledWith([
            "-xzf",
            "/backups/db-backup-20260729-113813.tar.gz",
            "-C",
            expect.any(String),
        ]);

        // Ricarica lo stato dopo aver sovrascritto backup-settings.json dall'archivio.
        expect(backupStateMock.loadState).toHaveBeenCalledTimes(2);
        expect(jsonSettingsStoreMock.invalidateJsonSettingsCaches).toHaveBeenCalledTimes(1);
        // Ricaricati subito: i dati azienda portano il fuso orario, che il processo adotta al caricamento.
        expect(companyManagerMock.getCompanySettings.mock.invocationCallOrder[0]).toBeGreaterThan(
            jsonSettingsStoreMock.invalidateJsonSettingsCaches.mock.invocationCallOrder[0]
        );

        // Solo le due voci effettivamente presenti vengono copiate.
        expect(fsPromisesMock.cp).toHaveBeenCalledTimes(2);

        // La cartella temporanea di estrazione va ripulita alla fine.
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(
            expect.stringContaining("tmp-extract-"),
            expect.objectContaining({ recursive: true, force: true })
        );

        expect(result.message).toContain("Reinserisci a mano: Password NAS (SMB).");
    });

    /**
     * Il ripristino è il solo momento in cui la 2FA illeggibile si toglie: lo avvia un admin
     * autenticato, mentre al login un segreto che non si decifra lascia la 2FA chiusa.
     */
    it("dopo il dump toglie la 2FA illeggibile con la chiave locale e lo dice nel messaggio", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260101-000000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);
        authManagerMock.clearUnreadableTwoFactorSecrets.mockResolvedValueOnce(["admin", "mario"]);

        const result = await restoreBackupFromExisting("db-dump-20260101-000000.sql", false);

        expect(authManagerMock.clearUnreadableTwoFactorSecrets).toHaveBeenCalledOnce();
        expect(backupProcessMock.runPsql.mock.invocationCallOrder[0]).toBeLessThan(
            authManagerMock.clearUnreadableTwoFactorSecrets.mock.invocationCallOrder[0]
        );
        expect(result.message).toContain("Verifica in due passaggi disattivata, da riattivare per: admin, mario.");
    });

    it("se il dump non arriva a destinazione non tocca la 2FA di nessuno", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260101-000000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockRejectedValueOnce(new Error("psql: errore"));

        await expect(restoreBackupFromExisting("db-dump-20260101-000000.sql", false)).rejects.toThrow("psql");

        expect(authManagerMock.clearUnreadableTwoFactorSecrets).not.toHaveBeenCalled();
    });

    it("applica le migrazioni pendenti subito dopo psql, sulla cartella drizzle", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);
        migratorMock.migrate.mockResolvedValueOnce(undefined);

        await restoreBackupFromExisting("db-dump-20260701-020000.sql", true);

        expect(migratorMock.migrate).toHaveBeenCalledWith(dbMock.db, { migrationsFolder: path.resolve("drizzle") });
        expect(backupProcessMock.runPsql.mock.invocationCallOrder[0]).toBeLessThan(
            migratorMock.migrate.mock.invocationCallOrder[0]
        );
    });

    it("segna il ripristino come fallito se le migrazioni falliscono", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);
        migratorMock.migrate.mockRejectedValueOnce(new Error("migrazione rotta"));

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", true)).rejects.toThrow(
            "migrazione rotta"
        );

        expect(backupStateMock.persistState).toHaveBeenCalledWith(
            expect.objectContaining({ lastRestoreStatus: "failed", lastRestoreError: "migrazione rotta" })
        );
        expect(backupLockMock.endRestore).toHaveBeenCalledTimes(1);
    });

    // `prepareRestoreSource` viene chiamato *dentro* il blocco try/finally di performRestore
    // (prima era fuori: un archivio invalido faceva sì che endRestore() non venisse mai
    // eseguito, e il lock del ripristino restava acquisito indefinitamente). Questo test
    // fissa che il lock si rilascia anche su questo fallimento.
    it("prepara la copia ristretta prima di svuotare lo schema: se fallisce, il database resta com'era", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        restoreSqlMock.writeRestrictedSql.mockRejectedValueOnce(new Error("disco pieno"));

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", true)).rejects.toThrow("disco pieno");

        expect(backupProcessMock.resetPublicSchema).not.toHaveBeenCalled();
        expect(backupProcessMock.runPsql).not.toHaveBeenCalled();
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(restrictedSqlDir, expect.anything());
    });

    /**
     * Un collegamento nell'archivio, copiato in `data/`, poteva far servire `secret.key` come
     * logo pubblico. Si guarda l'elenco prima di estrarre, e i file dopo.
     */
    it("rifiuta un archivio con un collegamento nell'elenco, senza estrarlo né toccare il database", async () => {
        const symlinkListing = "lrwxrwxrwx 0/0 0 2026-09-15 data/logo/logo.png -> ../secret.key";
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupProcessMock.runTar.mockResolvedValueOnce(symlinkListing);
        archiveSafetyMock.findUnsafeTarEntry.mockReturnValueOnce("lrwxrwxrwx 0/0 0 2026-09-15 data/logo/logo.png");

        await expect(restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false)).rejects.toThrow(
            "contiene un collegamento"
        );

        expect(backupProcessMock.runTar).toHaveBeenCalledTimes(1);
        expect(backupProcessMock.runTar).toHaveBeenCalledWith(["-tvzf", "/backups/db-backup-20260729-113813.tar.gz"]);
        expect(archiveSafetyMock.findUnsafeTarEntry).toHaveBeenCalledWith(symlinkListing);
        expect(backupProcessMock.runPsql).not.toHaveBeenCalled();
        expect(fsPromisesMock.cp).not.toHaveBeenCalled();
    });

    it("rifiuta un archivio se dopo l'estrazione trova un collegamento sfuggito all'elenco", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        archiveSafetyMock.findNonPlainEntry.mockResolvedValueOnce("data/logo/logo.png");

        await expect(restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false)).rejects.toThrow(
            "(data/logo/logo.png)"
        );

        expect(archiveSafetyMock.findNonPlainEntry).toHaveBeenCalledWith(expect.stringContaining("tmp-extract-"));
        expect(backupProcessMock.runPsql).not.toHaveBeenCalled();
        expect(fsPromisesMock.cp).not.toHaveBeenCalled();
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(
            expect.stringContaining("tmp-extract-"),
            expect.objectContaining({ recursive: true, force: true })
        );
    });

    it("un archivio senza dump.sql viene rifiutato prima di toccare il database, e il lock si rilascia comunque", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-corrotto.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupProcessMock.runTar.mockResolvedValueOnce(undefined);
        fsPromisesMock.access.mockRejectedValueOnce(new Error("ENOENT"));

        try {
            await restoreBackupFromExisting("db-backup-corrotto.tar.gz", false);
            expect.unreachable("doveva lanciare");
        } catch (error) {
            expect(error).toBeInstanceOf(BackupManagerError);
            expect((error as BackupManagerError).statusCode).toBe(400);
            expect((error as Error).message).toContain("manca dump.sql");
        }

        expect(backupProcessMock.runPsql).not.toHaveBeenCalled();
        expect(backupStateMock.persistState).toHaveBeenCalledWith(
            expect.objectContaining({
                lastRestoreStatus: "failed",
                lastRestoreError: expect.stringContaining("manca dump.sql") as string,
                lastRestoreFileName: "db-backup-corrotto.tar.gz",
            })
        );
        expect(backupLockMock.beginRestore).toHaveBeenCalledTimes(1);
        expect(backupLockMock.endRestore).toHaveBeenCalledTimes(1);
        // Anche in questo caso la cartella temporanea di estrazione viene ripulita.
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(
            expect.stringContaining("tmp-extract-"),
            expect.objectContaining({ recursive: true, force: true })
        );
    });

    it("un fallimento durante il ripristino (dentro il try) rilascia comunque il lock e registra l'errore", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockRejectedValueOnce(new Error("colonna mancante"));

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", false)).rejects.toThrow(
            "colonna mancante"
        );

        expect(backupStateMock.persistState).toHaveBeenCalledWith(
            expect.objectContaining({
                lastRestoreStatus: "failed",
                lastRestoreError: "colonna mancante",
                lastRestoreFileName: "db-dump-20260701-020000.sql",
            })
        );
        expect(backupLockMock.endRestore).toHaveBeenCalledTimes(1);
    });

    it("un archivio cifrato viene decifrato in un file temporaneo prima di essere estratto", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupCryptoMock.decryptArchiveFile.mockResolvedValueOnce(undefined);
        backupProcessMock.runTar.mockResolvedValueOnce(undefined);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);
        fsPromisesMock.access.mockRejectedValue(new Error("ENOENT")).mockResolvedValueOnce(undefined);

        await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false);

        expect(backupCryptoMock.decryptArchiveFile).toHaveBeenCalledWith(
            "/backups/db-backup-20260729-113813.tar.gz",
            expect.stringContaining("tmp-extract-"),
            undefined
        );
        // Il tar estrae il file appena decifrato, non l'archivio cifrato originale.
        const tarArgs = backupProcessMock.runTar.mock.calls[0][0] as string[];
        expect(tarArgs[1]).not.toBe("/backups/db-backup-20260729-113813.tar.gz");
        expect(backupKeyMock.setBackupKey).not.toHaveBeenCalled();
    });

    it("una chiave di backup incollata a mano viene usata per decifrare e poi salvata come chiave locale", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupCryptoMock.decryptArchiveFile.mockResolvedValueOnce(undefined);
        backupProcessMock.runTar.mockResolvedValueOnce(undefined);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);
        fsPromisesMock.access.mockRejectedValue(new Error("ENOENT")).mockResolvedValueOnce(undefined);

        const pastedKey = "ab".repeat(32);
        await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, pastedKey);

        expect(backupKeyMock.decodeBackupKeyOverride).toHaveBeenCalledWith(pastedKey);
        expect(backupCryptoMock.decryptArchiveFile).toHaveBeenCalledWith(
            "/backups/db-backup-20260729-113813.tar.gz",
            expect.stringContaining("tmp-extract-"),
            Buffer.from(pastedKey, "hex")
        );
        expect(backupKeyMock.setBackupKey).toHaveBeenCalledWith(pastedKey);
    });

    it("una chiave di backup sbagliata fa fallire il ripristino prima di toccare il database", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupCryptoMock.decryptArchiveFile.mockRejectedValueOnce(new backupCryptoMock.BackupDecryptAuthError());

        await expect(restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false)).rejects.toThrow(
            "cifrato con una chiave diversa"
        );

        expect(backupProcessMock.runTar).not.toHaveBeenCalled();
        expect(backupProcessMock.runPsql).not.toHaveBeenCalled();
        expect(backupKeyMock.setBackupKey).not.toHaveBeenCalled();
    });

    it("segnala che la chiave incollata a mano è sbagliata con un messaggio diverso", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupCryptoMock.decryptArchiveFile.mockRejectedValueOnce(new backupCryptoMock.BackupDecryptAuthError());

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, "ab".repeat(32))
        ).rejects.toThrow("La chiave di backup inserita non è corretta");

        expect(backupKeyMock.setBackupKey).not.toHaveBeenCalled();
    });
});

describe("restoreBackupFromUpload", () => {
    it("scrive il file caricato con il suffisso .sql e lo elimina sempre alla fine", async () => {
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);

        await restoreBackupFromUpload(Buffer.from("dump sql"), "vecchio-dump.sql", false);

        expect(fsPromisesMock.writeFile).toHaveBeenCalledWith(
            expect.stringMatching(/upload-\d+\.sql$/),
            expect.any(Buffer)
        );
        expect(fsPromisesMock.unlink).toHaveBeenCalledWith(expect.stringMatching(/upload-\d+\.sql$/));
    });

    it("scrive il file caricato con il suffisso .tar.gz per un archivio", async () => {
        backupFilesMock.isArchiveFileName.mockReturnValue(true);
        backupProcessMock.runTar.mockResolvedValueOnce(undefined);
        backupProcessMock.runPsql.mockResolvedValueOnce(undefined);
        fsPromisesMock.access.mockResolvedValueOnce(undefined).mockRejectedValue(new Error("ENOENT"));

        await restoreBackupFromUpload(Buffer.from("archivio"), "caricato.tar.gz", false);

        expect(fsPromisesMock.writeFile).toHaveBeenCalledWith(
            expect.stringMatching(/upload-\d+\.tar\.gz$/),
            expect.any(Buffer)
        );
        expect(fsPromisesMock.unlink).toHaveBeenCalledWith(expect.stringMatching(/upload-\d+\.tar\.gz$/));
    });

    it("elimina il file temporaneo anche se il ripristino fallisce", async () => {
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.runPsql.mockRejectedValueOnce(new Error("database non raggiungibile"));

        await expect(restoreBackupFromUpload(Buffer.from("x"), "upload.sql", false)).rejects.toThrow(
            "database non raggiungibile"
        );

        expect(fsPromisesMock.unlink).toHaveBeenCalledWith(expect.stringMatching(/upload-\d+\.sql$/));
    });
});
