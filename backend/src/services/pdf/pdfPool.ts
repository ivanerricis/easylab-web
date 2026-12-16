/**
 * Le stampe PDF passano da qui: un piccolo pool di worker_thread (`piscina`) che esegue
 * `pdfWorker.ts`, così l'impaginazione non ferma il thread principale. Vedi `pdfWorker.ts`
 * per il perché.
 *
 * - Due worker al massimo (uno solo su macchine con due core): la VM di produzione è piccola e
 *   una stampa occupa un core intero. Le stampe in più aspettano in coda.
 * - Coda limitata: oltre `maxQueue` stampe in attesa si risponde 503 invece di accumulare
 *   lavoro che nessuno aspetterà più (chi ha chiesto il PDF avrà già chiuso la scheda).
 * - I worker si spengono dopo un minuto senza stampe: pdfmake con i font pesa qualche decina di
 *   MB per thread, e di solito si stampa di rado.
 */
import { availableParallelism } from "node:os";
import path from "node:path";
import { Piscina } from "piscina";
import { ApiError } from "../apiError";
import type { PdfJob, PdfKind, pdfRenderers } from "./pdfWorker";
import { loadLogoDataUrl } from "./shared";

const maxQueue = 50;

// Da `dist/` il worker è il .js compilato. Da sorgente (ts-node-dev in sviluppo, vitest nei test)
// è il .ts, caricato con ts-node: il worker vero gira anche lì, senza un ramo "senza worker" che
// si comporterebbe in modo diverso dalla produzione.
const runningFromSource = __filename.endsWith(".ts");

let pool: Piscina<PdfJob, Uint8Array> | null = null;

const getPool = () => {
    if (!pool) {
        pool = new Piscina<PdfJob, Uint8Array>({
            filename: path.join(__dirname, runningFromSource ? "pdfWorker.ts" : "pdfWorker.js"),
            execArgv: runningFromSource ? ["-r", "ts-node/register/transpile-only"] : [],
            minThreads: 0,
            maxThreads: Math.max(1, Math.min(2, availableParallelism() - 1)),
            idleTimeout: 60_000,
            maxQueue,
        });
    }

    return pool;
};

export class PdfQueueFullError extends ApiError {}

const queueFullError = () => new PdfQueueFullError("Troppe stampe in corso: riprova tra qualche secondo", 503);

type PdfInput<K extends PdfKind> = Parameters<(typeof pdfRenderers)[K]>[0];

/** Impagina il PDF in un worker e restituisce il file. */
export const renderPdf = async <K extends PdfKind>(kind: K, data: PdfInput<K>): Promise<Buffer> => {
    const workers = getPool();

    // Prima di leggere il logo: con la coda piena non serve nemmeno quello. Non basta da solo:
    // fra il controllo e `run` c'è l'attesa del logo, e tante richieste insieme lo passano tutte.
    if (workers.queueSize >= maxQueue) {
        throw queueFullError();
    }

    const logoDataUrl = await loadLogoDataUrl();

    try {
        const result = await workers.run({ kind, data, logoDataUrl });
        return Buffer.from(result.buffer, result.byteOffset, result.byteLength);
    } catch (error) {
        // piscina rifiuta il job con un errore generico, che diventerebbe un 500.
        if (error instanceof Error && error.message === "Task queue is at limit") {
            throw queueFullError();
        }
        throw error;
    }
};

/** Allo spegnimento del server: chiude i worker (una stampa ancora in corso si interrompe). */
export const destroyPdfPool = async () => {
    const current = pool;
    pool = null;
    await current?.destroy();
};
