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
    rename: vi.fn(),
    stat: vi.fn(),
    lstat: vi.fn(),
}));

vi.mock("node:fs", () => ({
    default: { promises: fsPromisesMock },
}));

const backupFilesMock = vi.hoisted(() => ({
    archiveDataEntry: "data",
    archiveDumpEntry: "dump.sql",
    backedUpDataEntries: ["email-settings.json", "backup-settings.json", "company-settings.json", "logo"],
    getBackupDumpPath: vi.fn(),
    getConfiguredOutputDir: () => "backups",
    buildArchiveFilePath: (_dir: string, now: Date) => `/backups/safety-${now.getTime()}.tar.gz`,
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
    createBackupArchive: vi.fn(),
    loadSqlDump: vi.fn(),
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
    readPreviousBackupKeys: vi.fn(),
}));

vi.mock("./backupKey", () => backupKeyMock);

const customerFileIdsMock = vi.hoisted(() => ({
    readLastCustomerFileId: vi.fn(),
    reserveCustomerFileIds: vi.fn(),
    reserveNasCustomerFileIds: vi.fn(),
}));
vi.mock("./customerFileIds", () => customerFileIdsMock);

const customerFileQueriesMock = vi.hoisted(() => ({ resetNasCopyMarks: vi.fn() }));
vi.mock("../db/queries/customerFile", () => customerFileQueriesMock);

const updateManagerMock = vi.hoisted(() => ({ getUpdateStatus: vi.fn() }));
vi.mock("./updateManager", () => updateManagerMock);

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

const enoent = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });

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
    restoreTest: null,
    nextRestoreTestAt: null,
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
    updateManagerMock.getUpdateStatus.mockResolvedValue({ state: "idle" });
    customerFileIdsMock.readLastCustomerFileId.mockResolvedValue(41);
    backupKeyMock.readPreviousBackupKeys.mockResolvedValue([]);
    // Il nome per la copia di sicurezza è libero.
    fsPromisesMock.stat.mockRejectedValue(enoent());
    fsPromisesMock.rename.mockResolvedValue(undefined);
    fsPromisesMock.lstat.mockResolvedValue({});
});

describe("restoreBackupFromExisting", () => {
    it("propaga l'errore di getBackupDumpPath senza acquisire il lock", async () => {
        backupFilesMock.getBackupDumpPath.mockRejectedValueOnce(
            new BackupManagerError("File di dump non trovato", 404)
        );

        await expect(restoreBackupFromExisting("db-dump-20260101-000000.sql", false, undefined, true)).rejects.toThrow(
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

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", false, undefined, true)).rejects.toThrow(
            BackupManagerError
        );
        expect(backupLockMock.beginRestore).not.toHaveBeenCalled();
        expect(backupProcessMock.loadSqlDump).not.toHaveBeenCalled();
        expect(backupStateMock.persistState).not.toHaveBeenCalled();
    });

    it("ripristina un dump .sql storico senza toccare le impostazioni (nessun archivio da estrarre)", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);

        const result = await restoreBackupFromExisting("db-dump-20260701-020000.sql", false, undefined, true);

        expect(backupLockMock.beginRestore).toHaveBeenCalledTimes(1);
        expect(restoreSqlMock.writeRestrictedSql).toHaveBeenCalledWith(
            "/backups/db-dump-20260701-020000.sql",
            restrictedSqlPath
        );
        expect(backupProcessMock.loadSqlDump).toHaveBeenCalledWith(restrictedSqlPath, false);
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
        expect(result.message).toMatch(
            /^Ripristino completato\. Il database di prima è salvato in safety-\d+\.tar\.gz\.$/
        );
    });

    it("con resetSchema=true chiede reset e caricamento insieme", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);

        await restoreBackupFromExisting("db-dump-20260701-020000.sql", true, undefined, true);

        expect(backupProcessMock.loadSqlDump).toHaveBeenCalledExactlyOnceWith(restrictedSqlPath, true);
    });

    it("ripristina un archivio: riporta le impostazioni, invalida le cache e segnala i segreti da reinserire", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupProcessMock.runTar.mockResolvedValueOnce(undefined);
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);

        // 1a access: dump.sql nell'archivio estratto. Le 4 successive: le voci dati, di cui
        // solo le prime due presenti nell'archivio.
        fsPromisesMock.access
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce(undefined)
            .mockResolvedValueOnce(undefined)
            .mockRejectedValueOnce(enoent())
            .mockRejectedValueOnce(enoent());

        const stateAfterRestore = makeState({ smbPasswordEncrypted: "iv:tag:data" });
        backupStateMock.loadState.mockResolvedValueOnce(makeState()).mockResolvedValueOnce(stateAfterRestore);
        backupStateMock.findSecretsToReconfigure.mockResolvedValueOnce(["Password NAS (SMB)"]);

        const result = await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true);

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
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);
        authManagerMock.clearUnreadableTwoFactorSecrets.mockResolvedValueOnce(["admin", "mario"]);

        const result = await restoreBackupFromExisting("db-dump-20260101-000000.sql", false, undefined, true);

        expect(authManagerMock.clearUnreadableTwoFactorSecrets).toHaveBeenCalledOnce();
        expect(backupProcessMock.loadSqlDump.mock.invocationCallOrder[0]).toBeLessThan(
            authManagerMock.clearUnreadableTwoFactorSecrets.mock.invocationCallOrder[0]
        );
        expect(result.message).toContain("Verifica in due passaggi disattivata, da riattivare per: admin, mario.");
    });

    it("se il dump non arriva a destinazione non tocca la 2FA di nessuno", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260101-000000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.loadSqlDump.mockRejectedValueOnce(new Error("psql: errore"));

        await expect(restoreBackupFromExisting("db-dump-20260101-000000.sql", false, undefined, true)).rejects.toThrow(
            "psql"
        );

        expect(authManagerMock.clearUnreadableTwoFactorSecrets).not.toHaveBeenCalled();
    });

    it("applica le migrazioni pendenti subito dopo psql, sulla cartella drizzle", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);
        migratorMock.migrate.mockResolvedValueOnce(undefined);

        await restoreBackupFromExisting("db-dump-20260701-020000.sql", true, undefined, true);

        expect(migratorMock.migrate).toHaveBeenCalledWith(dbMock.db, { migrationsFolder: path.resolve("drizzle") });
        expect(backupProcessMock.loadSqlDump.mock.invocationCallOrder[0]).toBeLessThan(
            migratorMock.migrate.mock.invocationCallOrder[0]
        );
    });

    it("segna il ripristino come fallito se le migrazioni falliscono", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-dump-20260701-020000.sql");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);
        migratorMock.migrate.mockRejectedValueOnce(new Error("migrazione rotta"));

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", true, undefined, true)).rejects.toThrow(
            "migrazione rotta"
        );

        expect(backupStateMock.persistState).toHaveBeenCalledWith(
            expect.objectContaining({
                lastRestoreStatus: "failed",
                lastRestoreError: expect.stringContaining("migrazione rotta") as string,
            })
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

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", true, undefined, true)).rejects.toThrow(
            "disco pieno"
        );

        expect(backupProcessMock.loadSqlDump).not.toHaveBeenCalled();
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

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true)
        ).rejects.toThrow("contiene un collegamento");

        expect(backupProcessMock.runTar).toHaveBeenCalledTimes(1);
        expect(backupProcessMock.runTar).toHaveBeenCalledWith(["-tvzf", "/backups/db-backup-20260729-113813.tar.gz"]);
        expect(archiveSafetyMock.findUnsafeTarEntry).toHaveBeenCalledWith(symlinkListing);
        expect(backupProcessMock.loadSqlDump).not.toHaveBeenCalled();
        expect(fsPromisesMock.cp).not.toHaveBeenCalled();
    });

    it("rifiuta un archivio se dopo l'estrazione trova un collegamento sfuggito all'elenco", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        archiveSafetyMock.findNonPlainEntry.mockResolvedValueOnce("data/logo/logo.png");

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true)
        ).rejects.toThrow("(data/logo/logo.png)");

        expect(archiveSafetyMock.findNonPlainEntry).toHaveBeenCalledWith(expect.stringContaining("tmp-extract-"));
        expect(backupProcessMock.loadSqlDump).not.toHaveBeenCalled();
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
        fsPromisesMock.access.mockRejectedValueOnce(enoent());

        try {
            await restoreBackupFromExisting("db-backup-corrotto.tar.gz", false, undefined, true);
            expect.unreachable("doveva lanciare");
        } catch (error) {
            expect(error).toBeInstanceOf(BackupManagerError);
            expect((error as BackupManagerError).statusCode).toBe(400);
            expect((error as Error).message).toContain("manca dump.sql");
        }

        expect(backupProcessMock.loadSqlDump).not.toHaveBeenCalled();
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
        backupProcessMock.loadSqlDump.mockRejectedValueOnce(new Error("colonna mancante"));

        await expect(restoreBackupFromExisting("db-dump-20260701-020000.sql", false, undefined, true)).rejects.toThrow(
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
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);
        fsPromisesMock.access.mockRejectedValue(enoent()).mockResolvedValueOnce(undefined);

        await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true);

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
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);
        fsPromisesMock.access.mockRejectedValue(enoent()).mockResolvedValueOnce(undefined);

        backupKeyMock.setBackupKey.mockResolvedValueOnce(true);
        customerFileQueriesMock.resetNasCopyMarks.mockResolvedValueOnce(undefined);

        const pastedKey = "ab".repeat(32);
        await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, pastedKey, true);

        expect(backupKeyMock.decodeBackupKeyOverride).toHaveBeenCalledWith(pastedKey);
        expect(backupCryptoMock.decryptArchiveFile).toHaveBeenCalledWith(
            "/backups/db-backup-20260729-113813.tar.gz",
            expect.stringContaining("tmp-extract-"),
            Buffer.from(pastedKey, "hex")
        );
        expect(backupKeyMock.setBackupKey).toHaveBeenCalledWith(pastedKey);
        // Solo a ripristino riuscito, e dopo la copia di sicurezza, cifrata con la chiave di prima.
        const saved = backupKeyMock.setBackupKey.mock.invocationCallOrder[0];
        expect(saved).toBeGreaterThan(backupProcessMock.loadSqlDump.mock.invocationCallOrder[0]);
        expect(saved).toBeGreaterThan(backupProcessMock.createBackupArchive.mock.invocationCallOrder[0]);
        // Le copie dei file sul NAS sono cifrate con la chiave di prima: vanno rifatte.
        expect(customerFileQueriesMock.resetNasCopyMarks).toHaveBeenCalledOnce();
        // Il NAS si conosce solo con le impostazioni riportate dall'archivio.
        expect(customerFileIdsMock.reserveNasCustomerFileIds).toHaveBeenCalledOnce();
    });

    it("una chiave di backup sbagliata fa fallire il ripristino prima di toccare il database", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupCryptoMock.decryptArchiveFile.mockRejectedValueOnce(new backupCryptoMock.BackupDecryptAuthError());

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true)
        ).rejects.toThrow("cifrato con una chiave diversa");

        expect(backupProcessMock.runTar).not.toHaveBeenCalled();
        expect(backupProcessMock.loadSqlDump).not.toHaveBeenCalled();
        expect(backupKeyMock.setBackupKey).not.toHaveBeenCalled();
    });

    it("segnala che la chiave incollata a mano è sbagliata con un messaggio diverso", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupCryptoMock.decryptArchiveFile.mockRejectedValueOnce(new backupCryptoMock.BackupDecryptAuthError());

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, "ab".repeat(32), true)
        ).rejects.toThrow("La chiave di backup inserita non è corretta");

        expect(backupKeyMock.setBackupKey).not.toHaveBeenCalled();
    });
});

describe("ripristino di un backup non cifrato", () => {
    it.each([
        ["un dump .sql", "db-dump-20260701-020000.sql", false],
        ["un archivio in chiaro", "db-backup-20260729-113813.tar.gz", true],
    ])("%s chiede la conferma prima di cominciare", async (_name, fileName, isArchive) => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce(`/backups/${fileName}`);
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(isArchive);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValue(false);

        await expect(restoreBackupFromExisting(fileName, true)).rejects.toMatchObject({
            statusCode: 400,
            field: "allowUnencrypted",
        });

        expect(backupLockMock.beginRestore).not.toHaveBeenCalled();
        expect(backupStateMock.persistState).not.toHaveBeenCalled();
    });

    it("un archivio cifrato non chiede niente", async () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true).mockReturnValueOnce(true);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true).mockResolvedValueOnce(true);
        fsPromisesMock.access.mockRejectedValue(enoent()).mockResolvedValueOnce(undefined);

        await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false);

        expect(backupLockMock.beginRestore).toHaveBeenCalledOnce();
    });
});

describe("ripristino: sicurezza dei dati", () => {
    const sqlName = "db-dump-20260701-020000.sql";

    const useSqlDump = () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce(`/backups/${sqlName}`);
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
    };

    const useArchive = () => {
        backupFilesMock.getBackupDumpPath.mockResolvedValueOnce("/backups/db-backup-20260729-113813.tar.gz");
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(true);
    };

    it("con un aggiornamento in corso risponde 409 senza toccare niente", async () => {
        useSqlDump();
        updateManagerMock.getUpdateStatus.mockResolvedValueOnce({ state: "running" });

        await expect(restoreBackupFromExisting(sqlName, true, undefined, true)).rejects.toMatchObject({
            statusCode: 409,
        });

        expect(backupLockMock.beginRestore).not.toHaveBeenCalled();
        expect(backupProcessMock.loadSqlDump).not.toHaveBeenCalled();
    });

    it("salva il database di prima, poi carica, migra e rialza gli id dei file", async () => {
        useSqlDump();

        await restoreBackupFromExisting(sqlName, true, undefined, true);

        const order = [
            restoreSqlMock.writeRestrictedSql,
            backupProcessMock.createBackupArchive,
            customerFileIdsMock.readLastCustomerFileId,
            backupProcessMock.loadSqlDump,
            migratorMock.migrate,
            customerFileIdsMock.reserveCustomerFileIds,
        ].map((mock) => mock.mock.invocationCallOrder[0]);
        expect(order).toEqual([...order].sort((a, b) => a - b));
        expect(customerFileIdsMock.reserveCustomerFileIds).toHaveBeenCalledWith(41);
    });

    it("non scrive la copia di sicurezza sopra un archivio che c'è già", async () => {
        useSqlDump();
        vi.useFakeTimers({ now: 1_000_000 });
        fsPromisesMock.stat.mockResolvedValueOnce({});

        try {
            await restoreBackupFromExisting(sqlName, false, undefined, true);
        } finally {
            vi.useRealTimers();
        }

        expect(backupProcessMock.createBackupArchive).toHaveBeenCalledExactlyOnceWith("/backups/safety-1001000.tar.gz");
    });

    it("se la copia di sicurezza fallisce va avanti, lo dice e toglie il file a metà", async () => {
        useSqlDump();
        backupProcessMock.createBackupArchive.mockRejectedValueOnce(new Error("pg_dump rotto"));
        vi.spyOn(console, "error").mockImplementationOnce(() => {});

        const result = await restoreBackupFromExisting(sqlName, true, undefined, true);

        expect(backupProcessMock.loadSqlDump).toHaveBeenCalled();
        expect(result.message).toContain("non è stato possibile salvare una copia");
        expect(fsPromisesMock.rm).toHaveBeenCalledWith(expect.stringContaining("/backups/safety-"), { force: true });
    });

    it("se fallisce dopo il caricamento, l'errore dice dov'è il database di prima", async () => {
        useSqlDump();
        customerFileIdsMock.reserveCustomerFileIds.mockRejectedValueOnce(new Error("sequenza"));

        await expect(restoreBackupFromExisting(sqlName, true, undefined, true)).rejects.toThrow(
            /sequenza\. .*safety-\d+\.tar\.gz/
        );
    });

    it("se il ripristino fallisce la chiave incollata non sostituisce quella locale", async () => {
        useArchive();
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupProcessMock.loadSqlDump.mockRejectedValueOnce(new Error("psql: errore"));

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", true, "ab".repeat(32), true)
        ).rejects.toThrow("psql");

        expect(backupKeyMock.setBackupKey).not.toHaveBeenCalled();
    });

    it("apre con una chiave precedente l'archivio che quella locale non decifra", async () => {
        useArchive();
        const previousKey = Buffer.alloc(32, 7);
        backupCryptoMock.isEncryptedArchiveFile.mockResolvedValueOnce(true);
        backupCryptoMock.decryptArchiveFile.mockRejectedValueOnce(new backupCryptoMock.BackupDecryptAuthError());
        backupKeyMock.readPreviousBackupKeys.mockResolvedValueOnce([previousKey]);
        fsPromisesMock.access.mockRejectedValue(enoent()).mockResolvedValueOnce(undefined);

        await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true);

        expect(backupCryptoMock.decryptArchiveFile).toHaveBeenLastCalledWith(
            "/backups/db-backup-20260729-113813.tar.gz",
            expect.stringContaining("tmp-extract-"),
            previousKey
        );
        expect(backupKeyMock.setBackupKey).not.toHaveBeenCalled();
    });

    it("se la copia delle impostazioni fallisce, in data/ non cambia niente", async () => {
        useArchive();
        fsPromisesMock.cp.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("disco pieno"));

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true)
        ).rejects.toThrow("disco pieno");

        expect(fsPromisesMock.rename).not.toHaveBeenCalled();
    });

    it("recupera la voce rimasta solo in .restore-old prima di ripulire i resti", async () => {
        useArchive();
        fsPromisesMock.lstat.mockRejectedValueOnce(enoent());

        await restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true);

        const target = path.join("/fake/data", "email-settings.json");
        expect(fsPromisesMock.rename.mock.calls[0]).toEqual([`${target}.restore-old`, target]);
        const removed = fsPromisesMock.rm.mock.calls.findIndex(
            ([removedPath]) => removedPath === `${target}.restore-old`
        );
        expect(fsPromisesMock.rename.mock.invocationCallOrder[0]).toBeLessThan(
            fsPromisesMock.rm.mock.invocationCallOrder[removed]
        );
    });

    it("se lo scambio di una voce fallisce rimette quella di prima", async () => {
        useArchive();
        fsPromisesMock.rename.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("EBUSY"));

        await expect(
            restoreBackupFromExisting("db-backup-20260729-113813.tar.gz", false, undefined, true)
        ).rejects.toThrow("EBUSY");

        const target = path.join("/fake/data", "email-settings.json");
        expect(fsPromisesMock.rename).toHaveBeenLastCalledWith(`${target}.restore-old`, target);
    });
});

describe("restoreBackupFromUpload", () => {
    it("scrive il file caricato con il suffisso .sql e lo elimina sempre alla fine", async () => {
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);

        await restoreBackupFromUpload(Buffer.from("dump sql"), "vecchio-dump.sql", false, undefined, true);

        expect(fsPromisesMock.writeFile).toHaveBeenCalledWith(
            expect.stringMatching(/upload-\d+\.sql$/),
            expect.any(Buffer)
        );
        expect(fsPromisesMock.unlink).toHaveBeenCalledWith(expect.stringMatching(/upload-\d+\.sql$/));
    });

    it("scrive il file caricato con il suffisso .tar.gz per un archivio", async () => {
        backupFilesMock.isArchiveFileName.mockReturnValue(true);
        backupProcessMock.runTar.mockResolvedValueOnce(undefined);
        backupProcessMock.loadSqlDump.mockResolvedValueOnce(undefined);
        fsPromisesMock.access.mockResolvedValueOnce(undefined).mockRejectedValue(enoent());

        await restoreBackupFromUpload(Buffer.from("archivio"), "caricato.tar.gz", false, undefined, true);

        expect(fsPromisesMock.writeFile).toHaveBeenCalledWith(
            expect.stringMatching(/upload-\d+\.tar\.gz$/),
            expect.any(Buffer)
        );
        expect(fsPromisesMock.unlink).toHaveBeenCalledWith(expect.stringMatching(/upload-\d+\.tar\.gz$/));
    });

    it("elimina il file temporaneo anche se il ripristino fallisce", async () => {
        backupFilesMock.isArchiveFileName.mockReturnValueOnce(false);
        backupProcessMock.loadSqlDump.mockRejectedValueOnce(new Error("database non raggiungibile"));

        await expect(restoreBackupFromUpload(Buffer.from("x"), "upload.sql", false, undefined, true)).rejects.toThrow(
            "database non raggiungibile"
        );

        expect(fsPromisesMock.unlink).toHaveBeenCalledWith(expect.stringMatching(/upload-\d+\.sql$/));
    });
});
