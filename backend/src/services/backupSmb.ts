/**
 * Copia del backup sulla condivisione di rete (NAS) tramite smbclient.
 */
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { BackupManagerError } from "./backupError";
import {
    backupFileNameScanPattern,
    getBackupSortKey,
    partialArchiveScanPattern,
    partialSuffix,
    selectBackupsToDelete,
} from "./backupFiles";

export const defaultSmbPort = 445;
const smbTestTimeoutMs = 15_000;
const smbMkdirTimeoutMs = 15_000;
const smbPutTimeoutMs = 30 * 60 * 1000;

export type SmbConnectionConfig = {
    host: string;
    share: string;
    path: string;
    domain: string;
    port: number;
    username: string;
    password: string;
};

const smbTarget = (config: SmbConnectionConfig) => `//${config.host}/${config.share}`;

/**
 * Caratteri ammessi nella cartella remota sul NAS.
 *
 * smbclient tratta la stringa passata a `-c` come una lista di comandi separati da `;`, e
 * lo split avviene *prima* del quoting: le virgolette attorno al percorso non isolano
 * nulla. Un valore come `cartella; get payload /app/dist/index.js; echo ` nel campo
 * "cartella remota" faceva quindi eseguire a smbclient comandi scelti da chi lo scriveva.
 *
 * Verificato contro un server Samba vero: la shell escape `!` non esiste piu' nelle
 * versioni attuali ("!: command not found"), ma `get` e `put` bastano da soli - scrivono e
 * leggono file locali qualsiasi con i privilegi del backend. Da li' si esce dal container:
 * `put` porta `data/secret.key` o un dump del database sulla condivisione di chi attacca,
 * `get` sovrascrive il codice in `dist/`, che al riavvio successivo viene eseguito.
 *
 * Ripulire l'input dai caratteri pericolosi è una difesa fragile - basta dimenticarne uno,
 * e prima si toglievano solo le virgolette - quindi qui si accetta soltanto ciò che serve
 * davvero a un percorso SMB e si rifiuta tutto il resto. Lo spazio resta ammesso, ed è il
 * motivo per cui il percorso continua a essere racchiuso fra virgolette nel comando.
 */
export const smbPathPattern = /^[A-Za-z0-9 ._/\\-]*$/;

export const smbPathRequirementsMessage =
    "La cartella remota può contenere solo lettere, cifre, spazi e i caratteri . _ - / \\";

/**
 * Ultima barriera prima di comporre il comando: le rotte validano già con lo stesso
 * pattern, ma il percorso arriva anche dalle impostazioni salvate su disco, che un
 * ripristino da archivio può sostituire. Non è un valore di cui fidarsi qui.
 */
export const safeRemotePath = (config: SmbConnectionConfig): string => {
    const remotePath = config.path.trim();

    if (!smbPathPattern.test(remotePath)) {
        throw new BackupManagerError(smbPathRequirementsMessage, 400);
    }

    return remotePath;
};

// smbclient stampa la maggior parte delle diagnostiche (NT_STATUS_*, "Connection to
// ... failed") su stdout, non su stderr. Guardare solo stderr lascia come unico
// messaggio "terminato con codice 1", che non dice nulla — e soprattutto impedisce a
// ensureSmbRemoteDir di riconoscere NT_STATUS_OBJECT_NAME_COLLISION, cioè il caso
// normalissimo di cartella remota già esistente.
export const composeSmbErrorMessage = (stderr: string, stdout: string, code: number | null) => {
    const details = [stderr.trim(), stdout.trim()].filter(Boolean).join(" | ");

    return details || `smbclient terminato con codice ${code}`;
};

/** Esportata per la copia dei file dei clienti (`customerFilesNas.ts`), che compone i suoi comandi. */
export const runSmbClient = async (
    config: SmbConnectionConfig,
    command: string,
    timeoutMs: number,
    /**
     * Restituisce l'output anche con un codice d'uscita diverso da 0: con più comandi, un `get` di
     * un file che manca fa uscire con 1 ma gli altri sono andati. Chi la usa controlla da sé cosa
     * è arrivato. Timeout e smbclient mancante restano errori.
     */
    options: { tolerateExitCode?: boolean } = {}
): Promise<string> => {
    const args = [smbTarget(config), "-U", config.username, "-p", String(config.port)];

    if (config.domain) {
        args.push("-W", config.domain);
    }

    args.push("-c", command);

    const env = {
        ...process.env,
        PASSWD: config.password,
    };

    return new Promise<string>((resolve, reject) => {
        const child = spawn("smbclient", args, { env });
        let stderr = "";
        let stdout = "";
        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            child.kill();
        }, timeoutMs);

        child.stdin?.end();

        child.stderr.on("data", (chunk) => {
            stderr += chunk.toString();
        });

        child.stdout.on("data", (chunk) => {
            stdout += chunk.toString();
        });

        child.on("error", (error: NodeJS.ErrnoException) => {
            clearTimeout(timer);

            if (error.code === "ENOENT") {
                reject(new BackupManagerError("smbclient non trovato. Installa samba-client nel backend", 500));
                return;
            }

            reject(new BackupManagerError(`Errore avvio smbclient: ${error.message}`, 500));
        });

        child.on("close", (code) => {
            clearTimeout(timer);

            if (timedOut) {
                reject(new BackupManagerError("Timeout durante la comunicazione con il NAS", 504));
                return;
            }

            if (code === 0) {
                resolve(stdout);
                return;
            }

            if (options.tolerateExitCode) {
                resolve(`${stdout}\n${stderr}`);
                return;
            }

            reject(new BackupManagerError(composeSmbErrorMessage(stderr, stdout, code), 502));
        });
    });
};

// La cartella remota che esiste già è il caso normale, non un errore: dal secondo
// backup in poi il mkdir fallisce sempre così. Le versioni di Samba riportano la
// collisione con codici diversi, quindi si accettano entrambi.
export const isAlreadyExistsSmbError = (message: string) =>
    message.includes("NT_STATUS_OBJECT_NAME_COLLISION") || message.includes("NT_STATUS_OBJECT_NAME_EXISTS");

export const ensureSmbRemoteDir = async (config: SmbConnectionConfig) => {
    const remotePath = safeRemotePath(config);

    if (!remotePath) {
        return;
    }

    try {
        await runSmbClient(config, `mkdir "${remotePath}"`, smbMkdirTimeoutMs);
    } catch (error) {
        const message = error instanceof Error ? error.message : "";

        if (isAlreadyExistsSmbError(message)) {
            return;
        }

        throw error;
    }
};

export const testSmbConnection = async (config: SmbConnectionConfig) => {
    const remotePath = safeRemotePath(config);
    const command = remotePath ? `cd "${remotePath}"; ls` : "ls";

    await runSmbClient(config, command, smbTestTimeoutMs);
};

/**
 * Esegue un comando dentro la cartella remota. Con `cd "x"; comando` smbclient prosegue nella
 * radice della condivisione anche se il `cd` fallisce, ed esce con 0 (verificato contro Samba):
 * l'unica traccia è il messaggio nell'output, quindi va cercata.
 */
const runInRemoteDir = async (config: SmbConnectionConfig, command: string, timeoutMs: number) => {
    const remotePath = safeRemotePath(config);
    const output = await runSmbClient(config, remotePath ? `cd "${remotePath}"; ${command}` : command, timeoutMs);
    const cdError = output.match(/^cd \\.*NT_STATUS_\w+/m);

    if (cdError) {
        throw new BackupManagerError(`Cartella remota non raggiungibile: ${cdError[0]}`, 502);
    }

    return output;
};

/** La dimensione di `fileName` in un output di `ls`, o `null` se non è elencato. */
export const parseSmbFileSize = (output: string, fileName: string): number | null => {
    const escaped = fileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const match = output.match(new RegExp(`^\\s+${escaped}\\s+[A-Za-z]*\\s+(\\d+)\\s`, "m"));

    return match ? Number(match[1]) : null;
};

// `rename` di smbclient non sovrascrive (NT_STATUS_OBJECT_NAME_COLLISION, verificato): solo in
// quel caso si toglie il file di destinazione e si riprova.
const renameSmbFile = async (config: SmbConnectionConfig, from: string, to: string) => {
    const command = `rename "${from}" "${to}"`;

    try {
        await runInRemoteDir(config, command, smbMkdirTimeoutMs);
    } catch (error) {
        if (!(error instanceof Error) || !isAlreadyExistsSmbError(error.message)) {
            throw error;
        }

        await deleteSmbFile(config, to);
        await runInRemoteDir(config, command, smbMkdirTimeoutMs);
    }
};

/**
 * Carica il file con il suffisso `.partial`, ne controlla la dimensione e solo allora gli dà il
 * nome vero: un caricamento interrotto non deve sembrare un backup, né contare per la retention.
 * L'esito di `put` non basta (smbclient può uscire con 0 anche se il caricamento fallisce).
 */
export const uploadDumpToSmb = async (config: SmbConnectionConfig, localFilePath: string) => {
    await ensureSmbRemoteDir(config);

    const fileName = path.basename(localFilePath);
    const partialName = `${fileName}${partialSuffix}`;
    const { size } = await fs.promises.stat(localFilePath);

    try {
        await runInRemoteDir(config, `put "${localFilePath}" "${partialName}"`, smbPutTimeoutMs);

        const listing = await runInRemoteDir(config, `ls "${partialName}"`, smbTestTimeoutMs);
        const remoteSize = parseSmbFileSize(listing, partialName);

        if (remoteSize !== size) {
            throw new BackupManagerError(
                `Copia sul NAS incompleta: ${remoteSize ?? "nessun"} byte invece di ${size}`,
                502
            );
        }

        await renameSmbFile(config, partialName, fileName);
    } catch (error) {
        // Pulizia senza garanzie: se il NAS non risponde resta un `.partial`, che la retention
        // toglie più avanti.
        await deleteSmbFile(config, partialName).catch(() => {});
        throw error;
    }
};

// L'output di `ls` elenca anche "." e ".." e le dimensioni/date di ogni voce: il modo
// affidabile per isolare i nomi dei backup e cercare il pattern nel testo, non
// spezzare le righe per spazi (i nomi restanti nella cartella non seguono lo schema).
const extractBackupFileNames = (lsOutput: string): string[] => lsOutput.match(backupFileNameScanPattern) ?? [];

// `fileName` non arriva dall'utente: è uno dei nomi estratti dall'output di `ls` con i pattern
// di backupFiles.ts, o quello del backup appena creato: solo `db-backup-<timestamp>.tar.gz`
// (anche `.partial`) e il formato storico. Nessun carattere interpretato da smbclient può quindi finire qui.
const deleteSmbFile = async (config: SmbConnectionConfig, fileName: string) => {
    await runInRemoteDir(config, `del "${fileName}"`, smbMkdirTimeoutMs);
};

// Un `.partial` vecchio è un caricamento morto a metà (riavvio, NAS caduto). La soglia evita di
// toccare quello che un altro server sta caricando ora nella stessa cartella.
const stalePartialAgeMs = 48 * 60 * 60 * 1000;

const isStalePartial = (fileName: string, now: Date) => {
    const match = getBackupSortKey(fileName).match(/^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})$/);

    if (!match) {
        return false;
    }

    const [, year, month, day, hours, minutes, seconds] = match.map(Number);
    return now.getTime() - new Date(year, month - 1, day, hours, minutes, seconds).getTime() > stalePartialAgeMs;
};

// Stessa logica di pruneOldBackups (backupFiles.ts), applicata ai nomi elencati sul
// NAS invece che alla cartella locale.
export const computeSmbFilesToDelete = (fileNames: string[], keep: number, now: Date = new Date()): string[] =>
    selectBackupsToDelete(fileNames, keep, now);

// Cancellazioni in sequenza, non in parallelo: ogni chiamata apre una propria sessione
// smbclient e il NAS resta comunque il collo di bottiglia; in pratica c'e al massimo un
// file da eliminare per esecuzione, quindi il costo e trascurabile.
export const pruneOldSmbBackups = async (config: SmbConnectionConfig, keep: number) => {
    const output = await runInRemoteDir(config, "ls", smbTestTimeoutMs);
    const now = new Date();
    const filesToDelete = [
        ...computeSmbFilesToDelete(extractBackupFileNames(output), keep, now),
        ...(output.match(partialArchiveScanPattern) ?? []).filter((fileName) => isStalePartial(fileName, now)),
    ];

    for (const fileName of filesToDelete) {
        await deleteSmbFile(config, fileName);
    }
};

/**
 * Nomi e dimensioni dalle righe di `ls` di smbclient, solo per i nomi `<numero>.enc` della copia
 * dei file dei clienti:
 *
 *     "  12.enc                              A     2081  Tue Dec 22 10:19:29 2026"
 *
 * Serve perché, con più comandi in un solo `-c`, smbclient va avanti ed esce con 0 anche se un
 * `put` fallisce (verificato contro Samba): l'unica prova che un file è arrivato è vederlo
 * elencato, e con la dimensione giusta.
 */
export const parseSmbEncListing = (output: string): Map<string, number> => {
    const sizes = new Map<string, number>();

    for (const match of output.matchAll(/^\s+(\d+\.enc)\s+[A-Za-z]*\s+(\d+)\s/gm)) {
        sizes.set(match[1]!, Number(match[2]));
    }

    return sizes;
};
