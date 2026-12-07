import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Phase = "export" | "archive" | "smb" | "cleanup";

const runBackupNow = vi.fn<(origin: string, onPhase?: (phase: Phase) => void) => Promise<unknown>>();

vi.mock("./backupManager", () => ({
    runBackupNow: (origin: string, onPhase?: (phase: Phase) => void) => runBackupNow(origin, onPhase),
}));
vi.mock("./backupState", () => ({
    loadState: vi.fn().mockResolvedValue({ smbEnabled: true, smbPasswordEncrypted: "cifrata" }),
}));

import { beginRestore, endRestore } from "./backupLock";
import { getBackupRun, resetBackupRunForTests, startBackupRun } from "./backupRun";

beforeEach(() => {
    resetBackupRunForTests();
    runBackupNow.mockReset();
});

afterEach(() => {
    endRestore();
});

describe("startBackupRun", () => {
    it("risponde subito con il dump in corso, poi ne segue le fasi fino all'esito", async () => {
        let reportPhase!: (phase: Phase) => void;
        let finish!: (value: unknown) => void;
        runBackupNow.mockImplementation((_origin, onPhase) => {
            reportPhase = onPhase!;
            return new Promise((resolve) => (finish = resolve));
        });

        const started = await startBackupRun();
        expect(started).toMatchObject({ id: 1, status: "running", phase: "export", smbEnabled: true });
        expect(runBackupNow).toHaveBeenCalledWith("manual", expect.any(Function));

        reportPhase("smb");
        expect(getBackupRun()).toMatchObject({ status: "running", phase: "smb" });

        finish({
            message: "Dump completato con successo",
            smbLastStatus: "success",
            lastDumpPath: "/nessuno/db.tar.gz",
        });
        // La dimensione si legge dal disco: l'esito arriva dopo un giro di I/O vero.
        await vi.waitFor(() => expect(getBackupRun()?.status).toBe("success"));

        // Il file non esiste: la dimensione resta sconosciuta, ma il nome arriva.
        expect(getBackupRun()).toMatchObject({
            status: "success",
            message: "Dump completato con successo",
            smbStatus: "success",
            dumpFileName: "db.tar.gz",
            dumpSizeBytes: null,
        });
        expect(getBackupRun()?.finishedAt).not.toBeNull();
    });

    it("registra l'errore se il dump fallisce", async () => {
        runBackupNow.mockRejectedValue(new Error("pg_dump terminato con codice 1"));

        await startBackupRun();
        await vi.waitFor(() => expect(getBackupRun()?.status).toBe("failed"));

        expect(getBackupRun()).toMatchObject({ status: "failed", error: "pg_dump terminato con codice 1" });
    });

    it("rifiuta un secondo dump mentre il primo è in corso", async () => {
        runBackupNow.mockReturnValue(new Promise(() => {}));

        await startBackupRun();
        await expect(startBackupRun()).rejects.toMatchObject({ statusCode: 409 });
        expect(runBackupNow).toHaveBeenCalledOnce();
    });

    it("rifiuta il dump durante un ripristino, senza cominciare un'esecuzione", async () => {
        beginRestore();

        await expect(startBackupRun()).rejects.toMatchObject({ statusCode: 409 });
        expect(getBackupRun()).toBeNull();
        expect(runBackupNow).not.toHaveBeenCalled();
    });

    it("a dump finito se ne può lanciare un altro, con un nuovo id", async () => {
        runBackupNow.mockResolvedValue({ message: "ok", smbLastStatus: "idle", lastDumpPath: null });

        await startBackupRun();
        await vi.waitFor(() => expect(getBackupRun()?.status).toBe("success"));
        const second = await startBackupRun();

        expect(second.id).toBe(2);
    });
});
