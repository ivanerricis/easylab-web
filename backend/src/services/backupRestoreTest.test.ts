/** Quando parte la prova mensile e quando si rinuncia. La prova vera sta in backupRestoreTest.db.test.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
    listBackupDumps: vi.fn(),
    getUpdateStatus: vi.fn(),
    isEncryptedBackup: vi.fn(),
    recordNotification: vi.fn(),
    sendBackupFailureEmail: vi.fn(),
    state: {} as Record<string, unknown>,
}));

vi.mock("../db", () => ({ pool: { query: vi.fn() } }));
vi.mock("./backupFiles", () => ({
    settingsDir: "/fake/data",
    getBackupDumpPath: (name: string) => Promise.resolve(`/fake/backups/${name}`),
    isArchiveFileName: (name: string) => name.endsWith(".tar.gz"),
    listBackupDumps: mocks.listBackupDumps,
}));
vi.mock("./backupManager", () => ({ sendBackupFailureEmail: mocks.sendBackupFailureEmail }));
vi.mock("./backupProcess", () => ({ databaseUrlFor: vi.fn(), loadSqlDump: vi.fn() }));
vi.mock("./backupRestore", () => ({ isEncryptedBackup: mocks.isEncryptedBackup, prepareRestoreSource: vi.fn() }));
vi.mock("./backupState", () => ({
    loadState: () => Promise.resolve(mocks.state),
    persistState: (next: Record<string, unknown>) => {
        mocks.state = next;
        return Promise.resolve();
    },
}));
vi.mock("./notificationManager", () => ({ recordNotification: mocks.recordNotification }));
vi.mock("./restoreSql", () => ({ writeRestrictedSql: vi.fn() }));
vi.mock("./updateManager", () => ({ getUpdateStatus: mocks.getUpdateStatus }));

import {
    assertNoOperationInProgress,
    beginDump,
    beginRestoreTest,
    endDump,
    endRestoreTest,
    isRestoreInProgress,
} from "./backupLock";
import {
    computeNextRestoreTestAt,
    getRestoreTestRun,
    resetRestoreTestRunForTests,
    runDueRestoreTest,
    startRestoreTest,
} from "./backupRestoreTest";

const due = new Date(2027, 0, 1, 4, 0);
const nextMonth = new Date(2027, 1, 1, 4, 0).toISOString();
const latest = "db-backup-20270101-020000.tar.gz";

beforeEach(() => {
    vi.useFakeTimers({ now: due, toFake: ["Date"] });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    resetRestoreTestRunForTests();
    mocks.state = { nextRestoreTestAt: due.toISOString(), restoreTest: null };
    mocks.listBackupDumps
        .mockReset()
        .mockResolvedValue([
            { fileName: "db-dump-20270102-020000.sql" },
            { fileName: latest },
            { fileName: "db-backup-20261231-020000.tar.gz" },
        ]);
    mocks.getUpdateStatus.mockReset().mockResolvedValue({ state: "success" });
    // Non cifrato: la prova fallisce subito, e basta per vedere se è partita e chi ha avvisato.
    mocks.isEncryptedBackup.mockReset().mockResolvedValue(false);
    mocks.recordNotification.mockReset();
    mocks.sendBackupFailureEmail.mockReset();
});

afterEach(() => {
    endDump();
    endRestoreTest();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe("prova mensile", () => {
    it("cade il primo del mese dopo alle 4, anche a cavallo dell'anno", () => {
        expect(computeNextRestoreTestAt(new Date(2026, 11, 27, 12))).toBe(due.toISOString());
        expect(computeNextRestoreTestAt(due)).toBe(nextMonth);
        expect(computeNextRestoreTestAt(new Date(2027, 0, 31, 23))).toBe(nextMonth);
    });

    it("la prima volta si limita a fissare la data", async () => {
        mocks.state = { nextRestoreTestAt: null };
        await runDueRestoreTest(new Date(2026, 11, 27));

        expect(mocks.state.nextRestoreTestAt).toBe(due.toISOString());
        expect(getRestoreTestRun()).toBeNull();
    });

    it("prima della data non parte", async () => {
        await runDueRestoreTest(new Date(due.getTime() - 60_000));
        expect(getRestoreTestRun()).toBeNull();
    });

    it("prova l'archivio più recente, fissa il mese dopo e avvisa se fallisce", async () => {
        await runDueRestoreTest();

        expect(getRestoreTestRun()).toMatchObject({ fileName: latest, status: "failed" });
        expect(mocks.state).toMatchObject({
            nextRestoreTestAt: nextMonth,
            restoreTest: { origin: "auto", status: "failed", fileName: latest },
        });
        expect(mocks.recordNotification).toHaveBeenCalledOnce();
        expect(mocks.sendBackupFailureEmail).toHaveBeenCalledWith(
            "Prova del backup non riuscita",
            expect.stringContaining(latest)
        );
    });

    it("con un'altra operazione in corso rimanda senza saltare il mese", async () => {
        beginDump();
        await runDueRestoreTest();
        endDump();
        mocks.getUpdateStatus.mockResolvedValue({ state: "running" });
        await runDueRestoreTest();

        expect(getRestoreTestRun()).toBeNull();
        expect(mocks.state.nextRestoreTestAt).toBe(due.toISOString());

        // Un aggiornamento "in corso" da più di un giorno è uno stato rimasto lì.
        await runDueRestoreTest(new Date(due.getTime() + 25 * 60 * 60 * 1000));
        expect(getRestoreTestRun()).not.toBeNull();
    });

    it("senza backup passa al mese dopo", async () => {
        mocks.listBackupDumps.mockResolvedValue([]);
        await runDueRestoreTest();

        expect(getRestoreTestRun()).toBeNull();
        expect(mocks.state.nextRestoreTestAt).toBe(nextMonth);
    });
});

describe("prova dal pulsante", () => {
    it("rifiuta durante un backup, un'altra prova o un aggiornamento", async () => {
        beginDump();
        await expect(startRestoreTest(latest)).rejects.toMatchObject({ statusCode: 409 });
        endDump();

        beginRestoreTest();
        await expect(startRestoreTest(latest)).rejects.toMatchObject({ statusCode: 409 });
        endRestoreTest();

        mocks.getUpdateStatus.mockResolvedValue({ state: "running" });
        await expect(startRestoreTest(latest)).rejects.toMatchObject({ statusCode: 409 });
    });

    it("durante la prova blocca backup e ripristini, ma non mette l'app in manutenzione", async () => {
        let finish!: (value: boolean) => void;
        mocks.isEncryptedBackup.mockReturnValue(new Promise((resolve) => (finish = resolve)));

        expect(await startRestoreTest(latest)).toMatchObject({ status: "running", phase: "open" });
        expect(() => assertNoOperationInProgress()).toThrow();
        expect(isRestoreInProgress()).toBe(false);

        finish(false);
        await vi.waitFor(() => expect(getRestoreTestRun()?.status).toBe("failed"));
        expect(() => assertNoOperationInProgress()).not.toThrow();
        // La data mensile non cambia: la prova a mano è in più.
        expect(mocks.state.nextRestoreTestAt).toBe(due.toISOString());
        expect(mocks.sendBackupFailureEmail).toHaveBeenCalledOnce();
    });
});
