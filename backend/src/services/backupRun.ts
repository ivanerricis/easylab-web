/**
 * Il dump lanciato a mano gira in background: la rotta risponde subito e la pagina legge qui a
 * che fase è (esportazione, archivio cifrato, copia sul NAS, pulizia), come fa con
 * l'aggiornamento. Prima la richiesta restava appesa per tutto il dump, e la pagina poteva solo
 * dire "in corso" senza sapere dove.
 *
 * Lo stato vive in memoria: un riavvio del backend durante un dump lo interrompe comunque, e la
 * pagina che non trova più l'esecuzione lo dice come errore.
 */
import fs from "node:fs";
import path from "node:path";
import { BackupManagerError } from "./backupError";
import { assertNoOperationInProgress } from "./backupLock";
import { loadState } from "./backupState";
import { runBackupNow, type BackupPhase } from "./backupManager";

export type BackupRun = {
    /** Cresce a ogni esecuzione: la pagina riconosce la propria anche se ne parte un'altra. */
    id: number;
    status: "running" | "success" | "failed";
    phase: BackupPhase | null;
    /** Se la copia sul NAS è attiva: la pagina mostra la fase solo in quel caso. */
    smbEnabled: boolean;
    startedAt: string;
    finishedAt: string | null;
    /** Il messaggio finale (riuscito, o riuscito ma con la copia sul NAS fallita). */
    message: string | null;
    error: string | null;
    smbStatus: "idle" | "success" | "failed" | null;
    dumpFileName: string | null;
    dumpSizeBytes: number | null;
};

let currentRun: BackupRun | null = null;
let lastRunId = 0;

export const getBackupRun = () => currentRun;

const statSize = async (filePath: string | null) => {
    if (!filePath) {
        return null;
    }

    try {
        return (await fs.promises.stat(filePath)).size;
    } catch {
        return null;
    }
};

/**
 * Avvia il dump e restituisce subito l'esecuzione. Il controllo "c'è già un'operazione in corso"
 * avviene qui, prima di rispondere, così un secondo clic riceve il 409 e non un'esecuzione che
 * fallisce dopo. `currentRun` in corso copre anche l'istante fra questa chiamata e il lock vero
 * preso da `runBackupNow` dopo aver letto le impostazioni.
 */
export const startBackupRun = async (): Promise<BackupRun> => {
    if (currentRun?.status === "running") {
        throw new BackupManagerError("E gia in corso un'operazione sul database", 409);
    }

    assertNoOperationInProgress();

    lastRunId += 1;
    const run: BackupRun = {
        id: lastRunId,
        status: "running",
        phase: "export",
        smbEnabled: false,
        startedAt: new Date().toISOString(),
        finishedAt: null,
        message: null,
        error: null,
        smbStatus: null,
        dumpFileName: null,
        dumpSizeBytes: null,
    };
    currentRun = run;

    try {
        const state = await loadState();
        run.smbEnabled = state.smbEnabled && Boolean(state.smbPasswordEncrypted);
    } catch {
        // Le impostazioni le rilegge `runBackupNow`, che riporterà l'errore vero.
    }

    void (async () => {
        try {
            const result = await runBackupNow("manual", (phase) => {
                run.phase = phase;
            });

            // Lo stato cambia per ultimo, insieme all'ora di fine: chi legge "success" deve
            // trovare già dimensione e messaggio (prima di `await statSize` la pagina poteva
            // leggere un esito senza la dimensione).
            const dumpSizeBytes = await statSize(result.lastDumpPath);
            run.message = result.message;
            run.smbStatus = run.smbEnabled ? result.smbLastStatus : null;
            run.dumpFileName = result.lastDumpPath ? path.basename(result.lastDumpPath) : null;
            run.dumpSizeBytes = dumpSizeBytes;
            run.finishedAt = new Date().toISOString();
            run.status = "success";
        } catch (error) {
            run.error = error instanceof Error ? error.message : "Errore durante il dump database";
            // La rotta ha già risposto 202, quindi il registro azioni segna solo l'avvio: l'esito
            // resta in `lastError` del backup e, qui, nel log del backend.
            console.error("Dump manuale non riuscito:", run.error);
            run.finishedAt = new Date().toISOString();
            run.status = "failed";
        }
    })();

    return { ...run };
};

/** Solo per i test: riparte da nessuna esecuzione. */
export const resetBackupRunForTests = () => {
    currentRun = null;
    lastRunId = 0;
};
