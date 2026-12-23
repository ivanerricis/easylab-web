/**
 * Chiave dedicata alla cifratura dell'archivio di backup (data/backup.key), separata da
 * data/secret.key: quest'ultima cifra le password salvate nelle impostazioni e non deve
 * mai lasciare il server; questa invece è pensata per essere esportata dall'amministratore
 * e conservata altrove (password manager, cassaforte). Senza una copia esterna, un
 * disastro che porta via server e disco insieme renderebbe illeggibile anche l'ultimo
 * backup rimasto sul NAS - esattamente il caso in cui servirebbe di più.
 */
import fs from "node:fs";
import path from "node:path";
import { BackupManagerError } from "./backupError";
import { createKeyFile } from "./keyFile";

const backupKeyLength = 32;
// Le chiavi sostituite da un ripristino, una per riga, la più recente in fondo. Senza, i backup
// cifrati con la chiave di prima (a partire dalla copia di sicurezza fatta dal ripristino stesso)
// non si aprirebbero più. Non è fra le voci di `backedUpDataEntries`: non finisce negli archivi.
const previousKeysFileName = "backup.key.previous";
const keyFilePath = (fileName: string) => path.join(process.cwd(), "data", fileName);

const backupKeyFileName = "backup.key";

const backupKey = createKeyFile({
    fileName: backupKeyFileName,
    length: backupKeyLength,
    invalidKeyError: () =>
        new BackupManagerError("data/backup.key non contiene una chiave valida: il file non è stato sovrascritto", 500),
});

export const getOrCreateBackupKey = backupKey.load;

export const exportBackupKey = async (): Promise<string> => (await getOrCreateBackupKey()).toString("hex");

/**
 * Decodifica una chiave incollata a mano nel form di ripristino (esportata in precedenza
 * da un altro server). Un formato palesemente sbagliato viene rifiutato subito, prima di
 * arrivare al tentativo di decifratura.
 */
export const decodeBackupKeyOverride = (hex: string): Buffer => {
    const key = Buffer.from(hex.trim(), "hex");

    if (key.length !== backupKeyLength) {
        throw new BackupManagerError("Chiave di backup non valida", 400);
    }

    return key;
};

/**
 * Sostituisce la chiave locale con quella incollata al ripristino, una volta verificato
 * che decifra davvero l'archivio: da quel momento i prossimi backup su questa macchina
 * useranno la stessa chiave di quelli già esistenti sul NAS. Restituisce `true` se ha messo da
 * parte una chiave diversa che c'era prima.
 */
export const setBackupKey = async (hex: string): Promise<boolean> => {
    const key = decodeBackupKeyOverride(hex);
    const keptPrevious = await keepPreviousKey(key);
    await backupKey.replace(key);
    return keptPrevious;
};

const readKeyFile = async (fileName: string): Promise<string> => {
    try {
        return await fs.promises.readFile(keyFilePath(fileName), "utf-8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return "";
        }

        throw error;
    }
};

// Si legge il file com'è, non con `load()`, che ne creerebbe uno mancante e si fermerebbe su uno
// rovinato. Se la chiave non cambia non si tocca niente.
const keepPreviousKey = async (next: Buffer) => {
    const current = (await readKeyFile(backupKeyFileName)).trim();

    if (!current || Buffer.from(current, "hex").equals(next)) {
        return false;
    }

    await fs.promises.appendFile(keyFilePath(previousKeysFileName), `${current}\n`, { mode: 0o600 });
    return true;
};

/** Le chiavi usate in passato su questo server, dalla più recente: per aprire i backup di allora. */
export const readPreviousBackupKeys = async (): Promise<Buffer[]> =>
    (await readKeyFile(previousKeysFileName))
        .split("\n")
        .map((line) => Buffer.from(line.trim(), "hex"))
        .filter((key) => key.length === backupKeyLength)
        .reverse();

export const invalidateBackupKeyCache = backupKey.invalidate;
