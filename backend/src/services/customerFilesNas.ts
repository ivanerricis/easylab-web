import fs from "node:fs";
import path from "node:path";
import { decryptArchiveFile, encryptArchiveFile } from "./backupCrypto";
import { BackupManagerError } from "./backupError";
import { isRestoreInProgress } from "./backupLock";
import { getNasConfig, reportBackupProblem, resolveBackupProblem } from "./backupManager";
import {
    ensureSmbRemoteDir,
    isAlreadyExistsSmbError,
    parseSmbEncListing,
    runSmbClient,
    testSmbConnection,
    type SmbConnectionConfig,
} from "./backupSmb";
import {
    customerFilesRemoteDir as remoteDir,
    encName,
    isReservedFileId,
    readReservedRanges,
    reserveNasCustomerFileIds,
} from "./customerFileIds";
import { customerFilePath, customerFilesDir } from "./customerFiles";
import {
    clearNasCopyMarks,
    existingFileIds,
    getLastIssuedFileId,
    getNasCopyCounts,
    getNasMarkGeneration,
    listActiveCopiedFileIds,
    listActiveFilesForRecovery,
    listFilesDeletedBefore,
    listFilesPendingNasCopy,
    markFilesCopiedToNas,
    purgeDeletedFileRows,
} from "../db/queries/customerFile";

/**
 * Copia dei file dei clienti sul NAS, fuori dagli archivi di backup (CHANGELOG 2026-12-22): un
 * archivio per giorno conservato avrebbe moltiplicato i file per ogni giorno.
 *
 * Sul NAS, nella cartella dei backup: `customer-files/<id>.enc`, un file per file, cifrato con la
 * stessa chiave e lo stesso formato degli archivi (`backupCrypto.ts`). Il nome è solo l'id: nomi,
 * cartelle e clienti stanno nel database, che è negli archivi di backup.
 *
 * - **Copia**: dopo ogni backup riuscito, solo i file con `nas_copied_at` vuoto. Un id non cambia
 *   mai contenuto, quindi un file si ricopia solo se cambiano destinazione o chiave
 *   (`resetNasCopyMarks`) o se sul NAS non c'è più.
 * - **Pulizia** (una volta al giorno, nello stesso giro): i file eliminati da più di 30 giorni
 *   escono dal NAS e poi dal database. Escono anche le copie senza più una riga (il cliente
 *   eliminato), ma solo con id non oltre l'ultimo dato dalla sequenza e fuori dagli intervalli
 *   prenotati (`customerFileIds.ts`). Dopo il ripristino di un backup più vecchio, i file caricati
 *   dopo hanno id più alti della sequenza; la prenotazione la rialza, perché i file nuovi non li
 *   sovrascrivano, e ne ricorda gli id, perché la pulizia non li scambi per avanzi. Se l'elenco
 *   degli intervalli non si legge, le copie senza riga restano tutte.
 * - **Confronto** (con la pulizia): un file segnato come copiato che l'elenco del NAS non ha più
 *   torna da copiare. Solo con un elenco completo della cartella giusta (vedi
 *   `isCompleteListing`); uno sbaglio costa una copia in più, non cancella niente.
 * - **Recupero**: rimette sul disco i file attivi che mancano (disco perso, server nuovo).
 *
 * smbclient, con più comandi in un `-c`, va avanti ed esce con 0 anche se un `put` fallisce
 * (verificato contro Samba): ogni passo controlla con `ls` cosa è davvero sul NAS.
 *
 * Errore di un file o del NAS: un file che non va si salta, si conta e resta da fare. Tutto si
 * ferma invece (ogni gruppo dopo costerebbe un altro timeout) se smbclient lancia (timeout, manca),
 * se il `cd` nella cartella fallisce, o se la prova di connessione (`testSmbConnection`) non passa:
 * per la copia si fa quando di un gruppo non è arrivato niente (e si ferma anche se il NAS è pieno
 * e i file erano più d'uno), per il recupero quando manca qualcosa, dopo aver rimesso il resto.
 */

/** "MWB1" + IV (12) + auth tag (16): GCM non cambia la lunghezza dei dati. */
const encryptionOverheadBytes = 32;
const pageSize = 200;
const batchMaxFiles = 50;
const batchMaxBytes = 500 * 1024 * 1024;
const smbBatchTimeoutMs = 60 * 60 * 1000;
const smbListTimeoutMs = 5 * 60 * 1000;
const deleteBatchSize = 100;
export const nasPurgeAfterDays = 30;
const purgeEveryMs = 24 * 60 * 60 * 1000;

const failureKey = "backup:customer-files-nas-failed";
const failureTitle = "Copia dei file dei clienti sul NAS non riuscita";
const resolvedTitle = "Copia dei file dei clienti sul NAS di nuovo riuscita";

export const encryptedSizeOf = (sizeBytes: number) => sizeBytes + encryptionOverheadBytes;

const nasTmpDir = () => path.join(process.cwd(), "data", "tmp-nas");

/**
 * Il percorso locale finisce nel comando di smbclient fra virgolette: il comando si spezza ai `;`
 * prima del quoting (vedi `smbPathPattern`). È fatto da noi (cartella dei dati + id), ma la
 * cartella di lavoro non si sceglie qui: meglio rifiutare che comporre un comando sbagliato.
 */
const safeLocalPath = (localPath: string) => {
    if (!/^[A-Za-z0-9 ._/\\:-]+$/.test(localPath)) {
        throw new BackupManagerError(`Percorso locale non utilizzabile con smbclient: ${localPath}`, 500);
    }

    return localPath;
};

const ensureRemoteFilesDir = async (config: SmbConnectionConfig) => {
    await ensureSmbRemoteDir(config);

    try {
        await runSmbClient(config, `mkdir "${remoteDir(config)}"`, smbListTimeoutMs);
    } catch (error) {
        if (!isAlreadyExistsSmbError(error instanceof Error ? error.message : "")) {
            throw error;
        }
    }
};

/** Gruppi di file per un solo smbclient: una sessione per file sarebbe lentissima alla prima copia. */
export const groupForSmb = <T extends { sizeBytes: number }>(rows: T[]): T[][] => {
    const groups: T[][] = [];
    let current: T[] = [];
    let currentBytes = 0;

    for (const row of rows) {
        if (current.length > 0 && (current.length >= batchMaxFiles || currentBytes + row.sizeBytes > batchMaxBytes)) {
            groups.push(current);
            current = [];
            currentBytes = 0;
        }

        current.push(row);
        currentBytes += row.sizeBytes;
    }

    if (current.length > 0) {
        groups.push(current);
    }

    return groups;
};

const firstErrorLine = (output: string) =>
    output
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => /NT_STATUS_|does not exist|failed/i.test(line)) ?? null;

// --- Stato, in memoria: un riavvio del backend lo azzera, i numeri restano nel database ---

export type NasFilesActivity = {
    kind: "sync" | "recover";
    startedAt: string;
    done: number;
    total: number | null;
};

export type NasSyncOutcome = {
    at: string;
    status: "success" | "failed";
    copied: number;
    /** File attivi che mancano sul disco: non si possono copiare. */
    missingOnDisk: number;
    error: string | null;
};

export type NasRecoverOutcome = {
    at: string;
    status: "success" | "failed";
    recovered: number;
    notOnNas: number;
    /** File scaricati ma non rimessi al loro posto (copia rovinata, dimensione sbagliata). */
    failed: number;
    error: string | null;
};

let activity: NasFilesActivity | null = null;
let lastSync: NasSyncOutcome | null = null;
let lastRecover: NasRecoverOutcome | null = null;
let lastPurgeAt = 0;

/** L'esito dell'ultima copia da quando il server è acceso. */
export const getLastCustomerFilesSync = () => lastSync;

/** Solo per i test. */
export const resetCustomerFilesNasForTests = () => {
    activity = null;
    lastSync = null;
    lastRecover = null;
    lastPurgeAt = 0;
};

const beginActivity = (kind: NasFilesActivity["kind"]) => {
    const started: NasFilesActivity = { kind, startedAt: new Date().toISOString(), done: 0, total: null };
    activity = started;
    return started;
};

// --- Copia ---

type Failures = { failed: number; cause: string | null };

const addFailure = (tally: Failures, cause: string) => {
    tally.failed += 1;
    tally.cause ??= cause;
};

const errorMessage = (error: unknown, fallback: string) => (error instanceof Error ? error.message : fallback);

/** Con un `cd` fallito smbclient prosegue nella radice della condivisione: niente di quel giro vale. */
const assertInRemoteDir = (output: string) => {
    const cdError = output.match(/^cd \\.*NT_STATUS_\w+/m);

    if (cdError) {
        throw new BackupManagerError(`Cartella remota non raggiungibile: ${cdError[0]}`, 502);
    }
};

type CopyTally = Failures & { copied: number; missingOnDisk: number };

const copyGroup = async (config: SmbConnectionConfig, rows: { id: number; sizeBytes: number }[]) => {
    const tmpDir = nasTmpDir();
    const staged: { id: number; sizeBytes: number; tmpPath: string }[] = [];
    const result = { copied: [] as number[], missingOnDisk: 0, failed: 0, cause: null as string | null };

    try {
        for (const row of rows) {
            const tmpPath = path.join(tmpDir, encName(row.id));

            try {
                await encryptArchiveFile(customerFilePath(row.id), tmpPath);

                if ((await fs.promises.stat(tmpPath)).size !== encryptedSizeOf(row.sizeBytes)) {
                    await fs.promises.rm(tmpPath, { force: true });
                    addFailure(result, `il file ${row.id} sul disco non ha la dimensione attesa`);
                    continue;
                }

                staged.push({ ...row, tmpPath });
            } catch (error) {
                await fs.promises.rm(tmpPath, { force: true });

                // Il file manca sul disco (ripristino di un backup più vecchio, disco perso):
                // niente da copiare, lo dice lo stato e lo rimette il recupero, se è sul NAS.
                if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                    result.missingOnDisk += 1;
                } else {
                    addFailure(result, `file ${row.id}: ${errorMessage(error, "non leggibile")}`);
                }
            }
        }

        if (staged.length === 0) {
            return result;
        }

        const commands = [
            `cd "${remoteDir(config)}"`,
            ...staged.map((file) => `put "${safeLocalPath(file.tmpPath)}" "${encName(file.id)}"`),
            ...staged.map((file) => `ls "${encName(file.id)}"`),
        ];
        const output = await runSmbClient(config, commands.join("; "), smbBatchTimeoutMs, { tolerateExitCode: true });
        assertInRemoteDir(output);
        const listed = parseSmbEncListing(output);
        result.copied = staged
            .filter((file) => listed.get(encName(file.id)) === encryptedSizeOf(file.sizeBytes))
            .map((file) => file.id);
        const notArrived = staged.length - result.copied.length;

        if (notArrived > 0) {
            const cause = firstErrorLine(output) ?? "il NAS non li elenca";

            // Con qualcosa di arrivato non si prova niente: un errore qui lo farebbe ricopiare, e se
            // il NAS è caduto si ferma il gruppo dopo.
            if (result.copied.length === 0) {
                await testSmbConnection(config);

                // Un file solo che non entra (i grandi vanno da soli) si salta come gli altri.
                if (staged.length > 1 && /NT_STATUS_DISK_FULL/.test(output)) {
                    throw new BackupManagerError(`Spazio esaurito sul NAS: ${cause}`, 502);
                }
            }

            result.failed += notArrived;
            result.cause ??= cause;
        }

        return result;
    } finally {
        for (const file of staged) {
            await fs.promises.rm(file.tmpPath, { force: true });
        }
    }
};

/** Aggiorna `tally` gruppo per gruppo, così i conteggi restano anche se poi il NAS cade. */
const copyPendingFiles = async (
    config: SmbConnectionConfig,
    current: NasFilesActivity,
    generation: number,
    tally: CopyTally
) => {
    await fs.promises.mkdir(nasTmpDir(), { recursive: true });
    current.total = current.done + (await getNasCopyCounts()).pending;

    let afterId = 0;

    for (;;) {
        const rows = await listFilesPendingNasCopy(afterId, pageSize);

        if (rows.length === 0) {
            break;
        }

        afterId = rows[rows.length - 1]!.id;

        for (const group of groupForSmb(rows)) {
            const result = await copyGroup(config, group);
            // Segnati subito, gruppo per gruppo: se un gruppo dopo fallisce, questi non si rifanno.
            if (!(await markFilesCopiedToNas(result.copied, new Date(), generation))) {
                // Destinazione o chiave cambiate durante la copia: la prossima rifà tutto.
                return { stale: true };
            }

            tally.copied += result.copied.length;
            tally.missingOnDisk += result.missingOnDisk;
            tally.failed += result.failed;
            tally.cause ??= result.cause;
            current.done += group.length;
        }
    }

    return { stale: false };
};

const partialCopyMessage = async ({ failed, cause }: Failures) => {
    const { copied } = await getNasCopyCounts();
    const others = copied === 0 ? "" : copied === 1 ? ", l'altro è a posto" : `, gli altri ${copied} sono a posto`;

    return `${failed} file non ${failed === 1 ? "copiato" : "copiati"}${others} (${cause})`;
};

// --- Pulizia ---

const deleteRemote = async (config: SmbConnectionConfig, fileIds: number[]) => {
    const deleted: number[] = [];

    for (let index = 0; index < fileIds.length; index += deleteBatchSize) {
        const chunk = fileIds.slice(index, index + deleteBatchSize);
        const commands = [
            `cd "${remoteDir(config)}"`,
            ...chunk.map((id) => `del "${encName(id)}"`),
            ...chunk.map((id) => `ls "${encName(id)}"`),
        ];
        const output = await runSmbClient(config, commands.join("; "), smbListTimeoutMs, { tolerateExitCode: true });
        const stillThere = parseSmbEncListing(output);

        // Una copia che il NAS elenca ancora resta, con la sua riga: si riprova domani.
        deleted.push(...chunk.filter((id) => !stillThere.has(encName(id))));
    }

    return deleted;
};

/**
 * L'elenco prova qualcosa solo se è della cartella giusta ed è arrivato in fondo: nessun errore
 * (un `cd` fallito lascia `ls` nella radice, con codice 0), la voce "." della cartella e la riga
 * sullo spazio libero che smbclient scrive dopo l'ultima voce. Una cartella vuota vale: è il caso
 * del NAS sostituito allo stesso indirizzo.
 */
const isCompleteListing = (output: string) =>
    !/NT_STATUS_/.test(output) && /^\s+\.\s+[A-Za-z]*D/m.test(output) && /blocks of size \d+/.test(output);

export const purgeDeletedCustomerFiles = async (config: SmbConnectionConfig, now = new Date()) => {
    // Durante un ripristino righe e sequenza sono a metà: i file veri sembrerebbero avanzi.
    if (isRestoreInProgress()) {
        return { purgedRows: 0, orphansRemoved: 0, requeued: 0 };
    }

    const before = new Date(now.getTime() - nasPurgeAfterDays * 24 * 60 * 60 * 1000);
    const rows = await listFilesDeletedBefore(before);

    // Mai copiati: la riga non serve più a niente.
    await purgeDeletedFileRows(rows.filter((row) => row.nasCopiedAt === null).map((row) => row.id));

    const copied = rows.filter((row) => row.nasCopiedAt !== null).map((row) => row.id);
    await purgeDeletedFileRows(await deleteRemote(config, copied));

    const listing = await runSmbClient(config, `cd "${remoteDir(config)}"; ls`, smbListTimeoutMs);
    const listed = parseSmbEncListing(listing);

    // Copie senza riga: i file già eliminati di un cliente eliminato (la sua cancellazione toglie
    // anche quelle righe). Solo fino all'ultimo id dato dalla sequenza e fuori dagli intervalli
    // prenotati: vedi l'intestazione. La sequenza si legge **prima** degli intervalli, che una
    // prenotazione scrive prima di rialzarla.
    const remoteIds = [...listed.keys()].map((name) => Number(name.slice(0, -".enc".length)));
    const known = await existingFileIds(remoteIds);
    const maxId = await getLastIssuedFileId();
    const reserved = await readReservedRanges();

    if (reserved === null) {
        console.warn("Intervalli di id prenotati non leggibili: le copie senza riga sul NAS non si cancellano");
    }

    const orphans =
        reserved === null
            ? []
            : remoteIds.filter((id) => id <= maxId && !known.has(id) && !isReservedFileId(reserved, id));

    if (isRestoreInProgress()) {
        return { purgedRows: rows.length, orphansRemoved: 0, requeued: 0 };
    }

    await deleteRemote(config, orphans);

    let requeued: number[] = [];

    if (isCompleteListing(listing)) {
        requeued = (await listActiveCopiedFileIds()).filter((id) => !listed.has(encName(id)));
        await clearNasCopyMarks(requeued);
    }

    return { purgedRows: rows.length, orphansRemoved: orphans.length, requeued: requeued.length };
};

/**
 * Copia i file nuovi e, una volta al giorno, fa la pulizia. Null se non parte: NAS spento, oppure
 * una copia o un recupero già in corso (un backup che finisce durante una lunga prima copia non
 * ne avvia una seconda).
 */
export const syncCustomerFilesToNas = async (options: { forcePurge?: boolean } = {}) => {
    if (activity) {
        return null;
    }

    const current = beginActivity("sync");

    try {
        // Prima della connessione: vedi `getNasMarkGeneration`.
        const generation = getNasMarkGeneration();
        const config = await getNasConfig();

        if (!config) {
            return null;
        }

        const tally: CopyTally = { copied: 0, missingOnDisk: 0, failed: 0, cause: null };

        try {
            await ensureRemoteFilesDir(config);
            // Di nuovo a ogni giro: al ripristino o all'avvio il NAS poteva non rispondere.
            await reserveNasCustomerFileIds(config);
            let { stale } = await copyPendingFiles(config, current, generation, tally);

            if (!stale && (options.forcePurge || Date.now() - lastPurgeAt >= purgeEveryMs)) {
                const { requeued } = await purgeDeletedCustomerFiles(config);
                lastPurgeAt = Date.now();

                if (requeued > 0) {
                    // Il secondo giro riprova anche i falliti di prima: si ricontano da capo.
                    Object.assign(tally, { missingOnDisk: 0, failed: 0, cause: null });
                    ({ stale } = await copyPendingFiles(config, current, generation, tally));
                }
            }

            const error = tally.failed > 0 ? await partialCopyMessage(tally) : null;
            lastSync = {
                at: new Date().toISOString(),
                status: error ? "failed" : "success",
                copied: tally.copied,
                missingOnDisk: tally.missingOnDisk,
                error,
            };

            if (error) {
                console.error("Copia dei file dei clienti sul NAS incompleta:", error);
                await reportBackupProblem(failureKey, failureTitle, error);
            } else if (!stale) {
                await resolveBackupProblem(failureKey, resolvedTitle);
            }

            return lastSync;
        } catch (error) {
            const message = errorMessage(error, "Errore durante la copia sul NAS");
            lastSync = {
                at: new Date().toISOString(),
                status: "failed",
                copied: tally.copied,
                missingOnDisk: tally.missingOnDisk,
                error: message,
            };
            console.error("Copia dei file dei clienti sul NAS non riuscita:", message);
            await reportBackupProblem(failureKey, failureTitle, message);
            return lastSync;
        }
    } finally {
        activity = null;
    }
};

/**
 * Per il backup e per il pulsante: parte in background, gli errori li gestisce la copia. Il
 * pulsante «Copia ora» fa anche la pulizia, senza aspettare il giorno dopo.
 */
export const startCustomerFilesNasSync = (options: { forcePurge?: boolean } = {}) => {
    if (activity) {
        return false;
    }

    void syncCustomerFilesToNas(options).catch((error) => console.error("Copia dei file dei clienti sul NAS:", error));
    return true;
};

// --- Recupero ---

const listLocalFileIds = async () => {
    try {
        return new Set(
            (await fs.promises.readdir(customerFilesDir())).filter((name) => /^\d+$/.test(name)).map(Number)
        );
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return new Set<number>();
        }

        throw error;
    }
};

/** I file attivi che non ci sono sul disco. */
export const findFilesMissingOnDisk = async () => {
    const local = await listLocalFileIds();
    return (await listActiveFilesForRecovery()).filter((row) => !local.has(row.id));
};

type RecoverTally = Failures & { recovered: number };

const recoverGroup = async (
    config: SmbConnectionConfig,
    rows: { id: number; sizeBytes: number }[],
    tally: RecoverTally
) => {
    const tmpDir = nasTmpDir();
    const encPathOf = (row: { id: number }) => path.join(tmpDir, encName(row.id));
    const commands = [
        `cd "${remoteDir(config)}"`,
        ...rows.map((row) => `get "${encName(row.id)}" "${safeLocalPath(encPathOf(row))}"`),
    ];

    try {
        const output = await runSmbClient(config, commands.join("; "), smbBatchTimeoutMs, { tolerateExitCode: true });
        assertInRemoteDir(output);

        for (const row of rows) {
            const encPath = encPathOf(row);
            const plainPath = `${encPath}.plain`;

            if (!fs.existsSync(encPath)) {
                continue;
            }

            try {
                await decryptArchiveFile(encPath, plainPath);

                if ((await fs.promises.stat(plainPath)).size !== row.sizeBytes) {
                    throw new BackupManagerError("la copia sul NAS non ha la dimensione attesa", 502);
                }

                await fs.promises.mkdir(customerFilesDir(), { recursive: true });
                await fs.promises.rename(plainPath, customerFilePath(row.id));
                tally.recovered += 1;
            } catch (error) {
                const cause = `file ${row.id}: ${errorMessage(error, "non recuperato")}`;
                console.error("Recupero dal NAS,", cause);
                addFailure(tally, cause);
            } finally {
                await fs.promises.rm(plainPath, { force: true });
            }
        }

        // Un file non arrivato può non essere sul NAS, o il NAS può essere caduto. Dopo il giro
        // sopra, così quelli scaricati restano.
        if (rows.some((row) => !fs.existsSync(encPathOf(row)))) {
            await testSmbConnection(config);
        }
    } finally {
        for (const row of rows) {
            await fs.promises.rm(encPathOf(row), { force: true });
        }
    }
};

const partialRecoveryMessage = ({ failed, cause, recovered }: RecoverTally, notOnNas: number) =>
    `${failed} file non ${failed === 1 ? "recuperato" : "recuperati"}, ` +
    `${recovered} file ${recovered === 1 ? "rimesso" : "rimessi"} sul disco` +
    (notOnNas > 0 ? `, ${notOnNas} file non ${notOnNas === 1 ? "trovato" : "trovati"} sul NAS` : "") +
    ` (${cause})`;

export const recoverCustomerFilesFromNas = async () => {
    if (activity) {
        throw new BackupManagerError("È già in corso una copia o un recupero dei file dei clienti", 409);
    }

    const current = beginActivity("recover");

    try {
        const config = await getNasConfig();

        if (!config) {
            throw new BackupManagerError("La copia sul NAS non è attiva: impostala prima di recuperare i file", 400);
        }

        const tally: RecoverTally = { recovered: 0, failed: 0, cause: null };

        try {
            await fs.promises.mkdir(nasTmpDir(), { recursive: true });
            const missing = await findFilesMissingOnDisk();
            current.total = missing.length;

            for (const group of groupForSmb(missing)) {
                await recoverGroup(config, group, tally);
                current.done += group.length;
            }

            const notOnNas = missing.length - tally.recovered - tally.failed;
            lastRecover = {
                at: new Date().toISOString(),
                status: tally.failed > 0 ? "failed" : "success",
                recovered: tally.recovered,
                notOnNas,
                failed: tally.failed,
                error: tally.failed > 0 ? partialRecoveryMessage(tally, notOnNas) : null,
            };
        } catch (error) {
            lastRecover = {
                at: new Date().toISOString(),
                status: "failed",
                recovered: tally.recovered,
                notOnNas: 0,
                failed: tally.failed,
                error: errorMessage(error, "Errore durante il recupero dal NAS"),
            };
        }

        return lastRecover;
    } finally {
        activity = null;
    }
};

/** Per la rotta: controlla subito che si possa partire (409/400), poi lavora in background. */
export const startCustomerFilesRecovery = async () => {
    if (activity) {
        throw new BackupManagerError("È già in corso una copia o un recupero dei file dei clienti", 409);
    }

    if (!(await getNasConfig())) {
        throw new BackupManagerError("La copia sul NAS non è attiva: impostala prima di recuperare i file", 400);
    }

    void recoverCustomerFilesFromNas().catch((error) => console.error("Recupero dei file dei clienti:", error));
};

// --- Stato per il pannello Backup ---

export const getCustomerFilesNasStatus = async () => {
    const nasEnabled = (await getNasConfig()) !== null;
    const counts = await getNasCopyCounts();
    const missingOnDisk = (await findFilesMissingOnDisk()).length;

    return {
        nasEnabled,
        ...counts,
        missingOnDisk,
        activity: activity ? { ...activity } : null,
        lastSync,
        lastRecover,
        purgeAfterDays: nasPurgeAfterDays,
    };
};
