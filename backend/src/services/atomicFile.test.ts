import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { writeFileAtomically } from "./atomicFile";

describe("writeFileAtomically", () => {
    let directory: string;
    let filePath: string;

    beforeEach(async () => {
        directory = await fs.promises.mkdtemp(path.join(os.tmpdir(), "atomic-"));
        filePath = path.join(directory, "impostazioni.json");
    });

    afterEach(async () => {
        vi.restoreAllMocks();
        await fs.promises.rm(directory, { recursive: true, force: true });
    });

    it("sostituisce il file e non lascia niente accanto", async () => {
        await writeFileAtomically(filePath, "vecchio");
        await writeFileAtomically(filePath, "nuovo");

        expect(await fs.promises.readFile(filePath, "utf-8")).toBe("nuovo");
        expect(await fs.promises.readdir(directory)).toEqual(["impostazioni.json"]);
    });

    it("se si interrompe prima della fine il file di prima resta intero", async () => {
        await writeFileAtomically(filePath, "vecchio");
        vi.spyOn(fs.promises, "rename").mockRejectedValueOnce(new Error("disco pieno"));

        await expect(writeFileAtomically(filePath, "nuovo")).rejects.toThrow("disco pieno");
        expect(await fs.promises.readFile(filePath, "utf-8")).toBe("vecchio");
        expect(await fs.promises.readdir(directory)).toEqual(["impostazioni.json"]);
    });
});
