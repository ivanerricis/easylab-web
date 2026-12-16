import type { RequestHandler } from "express";
import { isRestoreInProgress } from "../services/backupLock";

/**
 * Mentre un ripristino riscrive il database, le altre richieste API aspettano fuori: 503 subito,
 * senza toccare il database.
 *
 * Con "svuota lo schema" ci sono alcuni secondi in cui le tabelle non esistono, e una richiesta
 * qualunque (il controllo periodico delle notifiche, per esempio) cercava la sessione in una
 * tabella assente: un 500 con lo stack nel log. Se invece la tabella c'era ma era ancora vuota, la
 * sessione risultava non valida e la persona veniva scollegata. La richiesta del ripristino è
 * partita prima e non passa di qui.
 */
export const rejectDuringRestore: RequestHandler = (_req, res, next) => {
    if (!isRestoreInProgress()) {
        next();
        return;
    }

    res.setHeader("Retry-After", "5");
    res.status(503).json({ message: "Ripristino del database in corso: riprova tra qualche secondo" });
};
