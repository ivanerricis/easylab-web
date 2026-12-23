import { beforeEach, describe, expect, it, vi } from "vitest";

const mkdir = vi.fn();
const readFile = vi.fn();
const writeFile = vi.fn();

// La scrittura atomica ha i suoi test: qui conta solo cosa si scrive e dove.
vi.mock("./atomicFile", () => ({
    writeFileAtomically: (filePath: string, content: unknown) => writeFile(filePath, content, "utf-8") as Promise<void>,
}));

vi.mock("node:fs", () => {
    const promises = {
        mkdir: (...args: unknown[]) => mkdir(...args),
        readFile: (...args: unknown[]) => readFile(...args),
        writeFile: (...args: unknown[]) => writeFile(...args),
    };
    return { default: { promises }, promises };
});

vi.mock("../db/queries/purchase", () => ({
    deletePurchasesRemovedBefore: vi.fn(),
}));

import { deletePurchasesRemovedBefore } from "../db/queries/purchase";
import { invalidateJsonSettingsCaches } from "./jsonSettingsStore";
import {
    PurchaseRetentionError,
    getPurchaseHistoryDays,
    purgeExpiredPurchases,
    setPurchaseHistoryDays,
    startPurchaseCleanupScheduler,
    stopPurchaseCleanupScheduler,
} from "./purchaseRetention";

const missingFile = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });

beforeEach(() => {
    vi.clearAllMocks();
    invalidateJsonSettingsCaches();
    mkdir.mockResolvedValue(undefined);
    writeFile.mockResolvedValue(undefined);
    readFile.mockRejectedValue(missingFile());
    vi.mocked(deletePurchasesRemovedBefore).mockResolvedValue(0);
});

describe("giorni di storico", () => {
    it("senza file vale 90 e il default non viene scritto", async () => {
        expect(await getPurchaseHistoryDays()).toBe(90);
        expect(writeFile).not.toHaveBeenCalled();
    });

    it("legge il valore salvato, e un valore fuori regola torna al default", async () => {
        readFile.mockResolvedValueOnce(JSON.stringify({ historyDays: 30 }));
        expect(await getPurchaseHistoryDays()).toBe(30);

        invalidateJsonSettingsCaches();
        readFile.mockResolvedValueOnce(JSON.stringify({ historyDays: 9999 }));
        expect(await getPurchaseHistoryDays()).toBe(90);
    });

    it("salva un valore valido su purchase-settings.json", async () => {
        expect(await setPurchaseHistoryDays(14)).toEqual({ historyDays: 14 });
        expect(String(writeFile.mock.calls[0][0])).toContain("purchase-settings.json");
        expect(await getPurchaseHistoryDays()).toBe(14);
    });

    it.each([0, 366, 1.5, Number.NaN])("rifiuta %s", async (value) => {
        await expect(setPurchaseHistoryDays(value)).rejects.toBeInstanceOf(PurchaseRetentionError);
        expect(writeFile).not.toHaveBeenCalled();
    });
});

describe("pulizia", () => {
    it("cancella le voci tolte prima di (adesso - N giorni), con una data finta", async () => {
        readFile.mockResolvedValueOnce(JSON.stringify({ historyDays: 10 }));
        vi.mocked(deletePurchasesRemovedBefore).mockResolvedValue(3);

        const removed = await purgeExpiredPurchases(new Date("2026-06-11T00:00:00Z"));

        expect(removed).toBe(3);
        expect(deletePurchasesRemovedBefore).toHaveBeenCalledWith(new Date("2026-06-01T00:00:00Z"));
    });

    it("lo scheduler gira subito e ogni ora, e si può fermare", async () => {
        vi.useFakeTimers();

        try {
            startPurchaseCleanupScheduler();
            startPurchaseCleanupScheduler();
            await vi.advanceTimersByTimeAsync(0);
            expect(deletePurchasesRemovedBefore).toHaveBeenCalledTimes(1);

            await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
            expect(deletePurchasesRemovedBefore).toHaveBeenCalledTimes(2);

            stopPurchaseCleanupScheduler();
            await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
            expect(deletePurchasesRemovedBefore).toHaveBeenCalledTimes(2);
        } finally {
            stopPurchaseCleanupScheduler();
            vi.useRealTimers();
        }
    });
});
