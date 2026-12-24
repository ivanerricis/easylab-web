import { pool } from "../db";

const checkTimeoutMs = 3 * 1000;
/** La rotta è aperta a tutti: una raffica di richieste non deve diventare una raffica di query. */
const cacheMs = 5 * 1000;

let last: { at: number; result: Promise<boolean> } | null = null;

const check = async (): Promise<boolean> => {
    let timer: NodeJS.Timeout | undefined;

    try {
        // Il pool aspetta fino a 30 secondi un client libero, l'healthcheck di Docker ne aspetta 5.
        await Promise.race([
            pool.query("SELECT 1"),
            new Promise((_, reject) => {
                timer = setTimeout(() => reject(new Error("timeout")), checkTimeoutMs);
            }),
        ]);
        return true;
    } catch {
        return false;
    } finally {
        clearTimeout(timer);
    }
};

/** Se il database risponde, per `/api/health`. Le richieste vicine condividono la stessa risposta. */
export const isDatabaseReachable = (now = Date.now()): Promise<boolean> => {
    if (!last || now - last.at >= cacheMs) {
        last = { at: now, result: check() };
    }

    return last.result;
};
