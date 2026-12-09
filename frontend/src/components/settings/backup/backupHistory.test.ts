import { describe, expect, it } from "vitest";
import type { BackupRunRecordDto } from "@/lib/api/settings";
import { buildBackupDays } from "./backupHistory";

const run = (at: Date, overrides: Partial<BackupRunRecordDto> = {}): BackupRunRecordDto => ({
    at: at.toISOString(),
    status: "success",
    origin: "auto",
    nas: null,
    ...overrides,
});

describe("buildBackupDays", () => {
    const today = new Date(2026, 11, 9, 15, 0);

    it("dà 30 giorni, dal più vecchio a oggi compreso, vuoti se non c'è nessun backup", () => {
        const days = buildBackupDays([], today);

        expect(days).toHaveLength(30);
        expect(days[0].date).toEqual(new Date(2026, 10, 10));
        expect(days[29].date).toEqual(new Date(2026, 11, 9));
        expect(days.every((day) => day.outcome === "none")).toBe(true);
    });

    it("un backup delle 00:30 ora locale cade in quel giorno, non in quello prima", () => {
        const days = buildBackupDays([run(new Date(2026, 11, 8, 0, 30))], today);

        expect(days[28].outcome).toBe("success");
        expect(days[27].outcome).toBe("none");
    });

    it("tiene l'esito peggiore del giorno: fallito, poi copia NAS fallita, poi riuscito", () => {
        const days = buildBackupDays(
            [
                run(new Date(2026, 11, 7, 2, 0)),
                run(new Date(2026, 11, 7, 11, 0), { status: "failed", origin: "manual" }),
                run(new Date(2026, 11, 8, 2, 0), { nas: "failed" }),
                run(new Date(2026, 11, 8, 9, 0), { nas: "success" }),
            ],
            today
        );

        expect(days[27]).toMatchObject({ outcome: "failed" });
        expect(days[27].runs).toHaveLength(2);
        expect(days[28].outcome).toBe("nas-failed");
    });

    it("ignora i backup più vecchi di 30 giorni", () => {
        const days = buildBackupDays([run(new Date(2026, 10, 9, 2, 0))], today);

        expect(days.every((day) => day.outcome === "none")).toBe(true);
    });
});
