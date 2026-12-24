import { deletePurchasesRemovedBefore } from "../db/queries/purchase";
import { ApiError } from "./apiError";
import { recordJobRun } from "./jobStatus";
import { createJsonSettingsStore } from "./jsonSettingsStore";

const minHistoryDays = 1;
const maxHistoryDays = 365;
const dayMs = 24 * 60 * 60 * 1000;
const cleanupIntervalMs = 60 * 60 * 1000;

type PurchaseRetentionState = { historyDays: number };

const defaultRetention: PurchaseRetentionState = { historyDays: 90 };

const isValidHistoryDays = (value: number) =>
    Number.isInteger(value) && value >= minHistoryDays && value <= maxHistoryDays;

const sanitizeRetention = (input: Partial<PurchaseRetentionState>): PurchaseRetentionState => {
    const historyDays = Number(input.historyDays);

    return { historyDays: isValidHistoryDays(historyDays) ? historyDays : defaultRetention.historyDays };
};

// Come per i log (logManager): un file mancante non viene scritto, il default vale finché nessuno
// lo cambia davvero.
const retentionStore = createJsonSettingsStore({
    fileName: "purchase-settings.json",
    defaults: defaultRetention,
    sanitize: sanitizeRetention,
    persistDefaults: false,
});

export class PurchaseRetentionError extends ApiError {}

export const getPurchaseHistoryDays = async (): Promise<number> => (await retentionStore.load()).historyDays;

export const setPurchaseHistoryDays = async (historyDays: number): Promise<PurchaseRetentionState> => {
    if (!isValidHistoryDays(historyDays)) {
        throw new PurchaseRetentionError(
            `La conservazione dello storico deve essere tra ${minHistoryDays} e ${maxHistoryDays} giorni`,
            400
        );
    }

    const next = { historyDays };
    await retentionStore.save(next);

    return next;
};

/** Cancella le voci tolte da più di N giorni (N dalle impostazioni). `now` si può passare nei test. */
export const purgeExpiredPurchases = async (now = new Date()): Promise<number> => {
    const historyDays = await getPurchaseHistoryDays();

    return deletePurchasesRemovedBefore(new Date(now.getTime() - historyDays * dayMs));
};

let cleanupTimer: NodeJS.Timeout | null = null;

const runCleanup = async () => {
    try {
        const removed = await purgeExpiredPurchases();
        recordJobRun("purchases");

        if (removed > 0) {
            console.log(`Voci «Da acquistare» scadute rimosse dallo storico: ${removed}`);
        }
    } catch (error) {
        recordJobRun("purchases", error);
        console.error("Errore pulizia dello storico «Da acquistare»:", error);
    }
};

export const startPurchaseCleanupScheduler = () => {
    if (cleanupTimer) {
        return;
    }

    void runCleanup();

    cleanupTimer = setInterval(() => {
        void runCleanup();
    }, cleanupIntervalMs);

    // Come lo scheduler delle sessioni: non deve tenere vivo il processo allo spegnimento.
    cleanupTimer.unref();
};

export const stopPurchaseCleanupScheduler = () => {
    if (!cleanupTimer) {
        return;
    }

    clearInterval(cleanupTimer);
    cleanupTimer = null;
};
