import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { removeLeftoverTempFiles } from "./startupCleanup";

let workDir: string;

const write = (relative: string) => {
    const filePath = path.join(workDir, "data", relative);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, "x");
};

const exists = (relative: string) => fs.existsSync(path.join(workDir, "data", relative));

const age = (relative: string, hours: number) => {
    const then = new Date(Date.now() - hours * 60 * 60 * 1000);
    fs.utimesSync(path.join(workDir, "data", relative), then, then);
};

beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "startup-cleanup-"));
    vi.spyOn(process, "cwd").mockReturnValue(workDir);
});

afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(workDir, { recursive: true, force: true });
});

describe("removeLeftoverTempFiles", () => {
    it("toglie le cartelle e i file temporanei rimasti", () => {
        const id = crypto.randomUUID();
        const leftovers = [
            "tmp-extract-1766480000000/archive.tar.gz",
            "tmp-sql-aB3dE9/restore.sql",
            "tmp-restore/upload-1.sql",
            "tmp-nas/1.enc.plain",
            "tmp-backup-1/dump.sql",
            `customer-files/12.tmp-${id}`,
            `signed-contracts/3.pdf.tmp-${id}`,
        ];
        leftovers.forEach(write);
        age("tmp-backup-1", 25);

        removeLeftoverTempFiles();

        expect(leftovers.filter(exists)).toEqual([]);
    });

    it("tiene un tmp-backup recente, che può essere di un altro processo", () => {
        write("tmp-backup-2/dump.sql");
        age("tmp-backup-2", 23);

        removeLeftoverTempFiles();

        expect(exists("tmp-backup-2/dump.sql")).toBe(true);
    });

    it("non tocca niente di diverso", () => {
        const kept = [
            "secret.key",
            "tmp-restore-mio/a",
            "tmp-extract-note/a",
            "tmp-sql-troppolungo/a",
            "tmp-nas.bak/a",
            "customer-files/12",
            "customer-files/12.tmp-abc",
            "signed-contracts/3.pdf",
            "signed-contracts/nota.tmp-abc",
        ];
        kept.forEach(write);

        removeLeftoverTempFiles();

        expect(kept.filter((name) => !exists(name))).toEqual([]);
    });

    it("non fallisce se non c'è niente o una cancellazione non riesce", () => {
        expect(removeLeftoverTempFiles).not.toThrow();

        write("tmp-nas/a");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        vi.spyOn(fs, "rmSync").mockImplementationOnce(() => {
            throw new Error("EPERM");
        });

        expect(removeLeftoverTempFiles).not.toThrow();
        expect(warn).toHaveBeenCalledOnce();
    });
});
