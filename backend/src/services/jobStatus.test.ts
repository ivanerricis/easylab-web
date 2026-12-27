import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./backupState", () => ({ loadState: vi.fn() }));
vi.mock("./customerFilesNas", () => ({ getLastCustomerFilesSync: vi.fn(() => null) }));
vi.mock("./updateSchedule", () => ({ getUpdateSchedule: vi.fn() }));

import { loadState } from "./backupState";
import { getLastCustomerFilesSync } from "./customerFilesNas";
import { getJobsOverview } from "./jobsOverview";
import { getJobRun, recordJobRun, resetJobRuns } from "./jobStatus";
import { createHourlyScheduler } from "./periodicScheduler";
import { getUpdateSchedule } from "./updateSchedule";

const backup = {
    autoEnabled: true,
    smbEnabled: true,
    nextRunAt: "2026-12-25T02:00:00.000Z",
    lastRunAt: "2026-12-24T02:00:00.000Z",
    lastRunStatus: "success",
    lastError: null,
    smbLastRunAt: "2026-12-24T02:01:00.000Z",
    smbLastStatus: "failed",
    smbLastError: "NAS spento",
    restoreTest: { at: "2026-12-01T03:00:00.000Z", status: "failed", error: "dump rotto" },
    nextRestoreTestAt: "2027-01-01T03:00:00.000Z",
};

beforeEach(() => {
    vi.useFakeTimers({ now: new Date("2026-12-24T10:00:00.000Z") });
    resetJobRuns();
    vi.mocked(loadState).mockResolvedValue(backup as never);
    vi.mocked(getUpdateSchedule).mockResolvedValue({ scheduledAt: null, lastOutcome: null } as never);
});

afterEach(() => {
    vi.useRealTimers();
});

describe("stato degli automatismi", () => {
    it("dopo un errore ricorda quando era riuscito l'ultima volta", () => {
        recordJobRun("logs");
        vi.advanceTimersByTime(60_000);
        recordJobRun("logs", new Error("disco pieno"));

        expect(getJobRun("logs")).toEqual({
            lastRunAt: "2026-12-24T10:01:00.000Z",
            lastSuccessAt: "2026-12-24T10:00:00.000Z",
            lastError: "disco pieno",
        });
    });

    it("gli scheduler a ore registrano ogni giro, riuscito o no", async () => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
        const check = vi.fn().mockRejectedValueOnce(new Error("database spento")).mockResolvedValue(undefined);
        const scheduler = createHourlyScheduler("rental-billing", "prova", check);

        scheduler.start();
        await vi.advanceTimersByTimeAsync(0);
        expect(getJobRun("rental-billing").lastError).toBe("database spento");

        await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
        expect(getJobRun("rental-billing")).toMatchObject({ lastError: null, lastRunAt: "2026-12-24T11:00:00.000Z" });

        scheduler.stop();
        consoleError.mockRestore();
    });

    it("un avviso fallito dentro un giro finito lo fa risultare fallito, non riuscito", async () => {
        const scheduler = createHourlyScheduler("contract-invoices", "prova", (onFailure) => {
            onFailure();
            return Promise.resolve(0);
        });

        scheduler.start();
        await vi.advanceTimersByTimeAsync(0);
        scheduler.stop();

        expect(getJobRun("contract-invoices")).toMatchObject({
            lastSuccessAt: null,
            lastError: "Avvisi non riusciti: 1. Si riprova in automatico.",
        });
    });

    it("di un errore del database mostra la causa, mai la query né i suoi valori", () => {
        const query = new Error("Failed query: select * from customer\nparams: Mario Rossi", {
            cause: new Error("connect ECONNREFUSED"),
        });

        recordJobRun("sessions", query);
        expect(getJobRun("sessions").lastError).toBe("connect ECONNREFUSED");

        recordJobRun("sessions", new Error("Failed query: select 1\nparams: Mario Rossi"));
        expect(getJobRun("sessions").lastError).not.toContain("Mario");
    });

    it("mette insieme i controlli a ore, i backup, il NAS e l'aggiornamento programmato", async () => {
        recordJobRun("sessions");
        vi.mocked(getLastCustomerFilesSync).mockReturnValue({
            at: "2026-12-24T02:02:00.000Z",
            status: "success",
            error: null,
        } as never);

        const jobs = await getJobsOverview();
        const byKey = Object.fromEntries(jobs.map((job) => [job.key, job]));

        expect(jobs).toHaveLength(11);
        expect(byKey.backup).toMatchObject({ status: "success", nextRunAt: backup.nextRunAt, error: null });
        expect(byKey["backup-nas"]).toMatchObject({ status: "failed", error: "NAS spento" });
        expect(byKey["backup-test"]).toMatchObject({
            status: "failed",
            error: "dump rotto",
            nextRunAt: "2027-01-01T03:00:00.000Z",
        });
        expect(byKey["customer-files-nas"]).toMatchObject({ status: "success" });
        expect(byKey.update).toMatchObject({ status: "idle", schedule: "Nessuno in programma" });
        expect(byKey.sessions).toMatchObject({ status: "success", schedule: "Ogni ora" });
        expect(byKey.purchases).toMatchObject({ status: "idle", lastRunAt: null });
    });
});
