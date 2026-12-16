import type { RequestHandler } from "express";
import { getInterventionStats } from "../db/queries/intervention";

type InterventionStats = Awaited<ReturnType<typeof getInterventionStats>>;
type Entry = { promise: Promise<InterventionStats>; expiresAt: number };

/**
 * I numeri della dashboard per qualche secondo, condivisi da tutti gli utenti: non dipendono da chi
 * li chiede.
 *
 * Lo stress test del 2026-12-16 (140.000 interventi) dava 150 ms per una richiesta da sola e 4,6 s
 * di p50 con 50 insieme: ogni apertura della dashboard rifaceva tre aggregazioni sull'intera
 * tabella. Le richieste uguali che arrivano mentre la query è in corso aspettano quella, e il
 * risultato vale `ttlMs`.
 *
 * Il rischio di una cache qui è vedere i contatori vecchi subito dopo aver salvato un intervento.
 * Per questo ogni scrittura riuscita sull'API la svuota (`clearInterventionStatsOnWrite`), senza
 * cercare una per una le rotte che toccano gli interventi. La scadenza copre il resto: il passare
 * del tempo (il mese in corso, "fino a oggi") e i lavori che non passano da una richiesta, come il
 * ripristino che finisce in background.
 */
const ttlMs = 5_000;
const entries = new Map<string, Entry>();

export const getCachedInterventionStats = (month: string | undefined, timeZone: string) => {
    const key = `${month ?? ""}|${timeZone}`;
    const cached = entries.get(key);

    if (cached && cached.expiresAt > Date.now()) {
        return cached.promise;
    }

    const entry: Entry = { promise: getInterventionStats(month, timeZone), expiresAt: Number.POSITIVE_INFINITY };
    entries.set(key, entry);
    entry.promise.then(
        () => {
            // Se nel frattempo una scrittura ha svuotato la cache, questo risultato può essere già
            // vecchio: chi lo stava aspettando lo riceve, ma non resta per i prossimi.
            if (entries.get(key) === entry) {
                entry.expiresAt = Date.now() + ttlMs;
            }
        },
        () => {
            if (entries.get(key) === entry) {
                entries.delete(key);
            }
        }
    );

    return entry.promise;
};

export const clearInterventionStats = () => {
    entries.clear();
};

const readOnlyMethods = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Svuota la cache delle statistiche a ogni richiesta che può scrivere: all'inizio, e di nuovo alla
 * fine, perché una lettura partita mentre la scrittura era in corso non resti in cache.
 */
export const clearInterventionStatsOnWrite: RequestHandler = (req, res, next) => {
    if (!readOnlyMethods.has(req.method)) {
        clearInterventionStats();
        res.on("finish", clearInterventionStats);
    }

    next();
};
