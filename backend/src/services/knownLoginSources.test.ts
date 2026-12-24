import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isKnownLoginSource, rememberLoginSource, resetLoginRateLimit } from "./loginRateLimit";

let workDir = "";

/** Come un riavvio: la memoria è vuota e il modulo si ricarica. */
const restart = async () => {
    vi.resetModules();
    const limiter = await import("./loginRateLimit.js");
    const { loadKnownLoginSources } = await import("./knownLoginSources.js");
    loadKnownLoginSources();
    return limiter;
};

beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "known-sources-"));
    vi.spyOn(process, "cwd").mockReturnValue(workDir);
    resetLoginRateLimit();
});

afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(workDir, { recursive: true, force: true });
});

const filePath = () => path.join(workDir, "data", "known-login-sources.json");

describe("loadKnownLoginSources", () => {
    it("un indirizzo da cui si è entrati resta conosciuto dopo un riavvio", async () => {
        const before = await restart();
        before.rememberLoginSource("mario", "1.2.3.4");
        await vi.waitFor(() => expect(fs.existsSync(filePath())).toBe(true));

        const after = await restart();
        expect(after).not.toBe(before);
        expect(after.isKnownLoginSource("mario", "1.2.3.4")).toBe(true);
        expect(after.isKnownLoginSource("mario", "5.6.7.8")).toBe(false);
    });

    it("con un file rovinato si parte lo stesso, da zero", async () => {
        fs.mkdirSync(path.join(workDir, "data"));
        fs.writeFileSync(filePath(), "{non json");
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

        const limiter = await restart();

        expect(limiter.isKnownLoginSource("mario", "1.2.3.4")).toBe(false);
        expect(warn).toHaveBeenCalledOnce();
    });

    it("senza averli caricati (i test, gli script) non si scrive niente", () => {
        rememberLoginSource("mario", "1.2.3.4");

        expect(isKnownLoginSource("mario", "1.2.3.4")).toBe(true);
        expect(fs.existsSync(filePath())).toBe(false);
    });
});
