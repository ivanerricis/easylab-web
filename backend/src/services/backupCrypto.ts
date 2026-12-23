/**
 * Cifratura/decifratura dell'archivio di backup (db-backup-*.tar.gz). Nome ed estensione
 * restano quelli di sempre - non cambia niente per retention, upload SMB o download -
 * cambia solo il contenuto del file, che passa da gzip in chiaro a questo contenitore:
 *
 *   [4 byte magic "MWB1"] [12 byte IV] [dati cifrati] [16 byte auth tag GCM]
 *
 * Tutto in streaming, mai l'intero file in RAM: un dump di centinaia di MB non deve
 * diventare un problema di memoria. L'auth tag di GCM è disponibile solo a cifratura
 * conclusa, quindi va scritto in coda invece che in testa; in decifratura lo si legge per
 * primo con una lettura posizionale, cosi da poterlo passare a `setAuthTag` prima di
 * leggere in streaming il resto del file.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import { Readable, Writable } from "node:stream";
import { BackupManagerError } from "./backupError";
import { partialSuffix } from "./backupFiles";
import { getOrCreateBackupKey } from "./backupKey";

const algorithm = "aes-256-gcm";
const ivLength = 12;
const tagLength = 16;
const magic = Buffer.from("MWB1", "ascii");
const headerLength = magic.length + ivLength;

/** Un'archivio cifrato con la chiave sbagliata o corrotto: il chiamante sa se contestualizzare
 * il messaggio (es. "hai incollato la chiave giusta?") in base a come è stata invocata la
 * decifratura, quindi qui resta un errore distinto invece di un BackupManagerError già scritto. */
export class BackupDecryptAuthError extends Error {
    constructor() {
        super("Impossibile decifrare l'archivio: chiave di backup errata o file corrotto");
    }
}

export const isEncryptedArchiveFile = async (filePath: string): Promise<boolean> => {
    const fh = await fs.promises.open(filePath, "r");

    try {
        const header = Buffer.alloc(magic.length);
        const { bytesRead } = await fh.read(header, 0, magic.length, 0);

        return bytesRead === magic.length && header.equals(magic);
    } finally {
        await fh.close();
    }
};

/** Decifra `sourcePath` dentro lo stream creato da `destination`. */
const pipeDecrypted = async (sourcePath: string, destination: () => NodeJS.WritableStream, key: Buffer) => {
    const { size } = await fs.promises.stat(sourcePath);

    if (size < headerLength + tagLength) {
        throw new BackupManagerError("Archivio cifrato non valido o corrotto", 400);
    }

    const fh = await fs.promises.open(sourcePath, "r");

    try {
        const header = Buffer.alloc(headerLength);
        await fh.read(header, 0, headerLength, 0);

        if (!header.subarray(0, magic.length).equals(magic)) {
            throw new BackupManagerError("Archivio cifrato non valido o corrotto", 400);
        }

        const iv = header.subarray(magic.length);

        const tag = Buffer.alloc(tagLength);
        await fh.read(tag, 0, tagLength, size - tagLength);

        // Il tag qui è sempre di 16 byte (lo legge `fh.read` a lunghezza fissa); dichiararlo
        // lo rende una garanzia di `crypto` invece che di come è scritta la lettura.
        const decipher = crypto.createDecipheriv(algorithm, key, iv, { authTagLength: tagLength });
        decipher.setAuthTag(tag);

        // Un file vuoto (un file cliente può esserlo) non ha dati cifrati, e `createReadStream`
        // rifiuta un intervallo vuoto: l'auth tag va comunque controllato.
        const source =
            size === headerLength + tagLength
                ? Readable.from([])
                : fs.createReadStream(sourcePath, {
                      fd: fh.fd,
                      autoClose: false,
                      start: headerLength,
                      end: size - tagLength - 1,
                  });

        try {
            await pipeline(source, decipher, destination());
        } catch (error) {
            if (error instanceof BackupManagerError) {
                throw error;
            }

            // GCM rifiuta in `final()` un auth tag che non torna: è il caso normale di
            // chiave sbagliata o file manomesso, non un errore di I/O da propagare cosi com'è.
            throw new BackupDecryptAuthError();
        }
    } finally {
        await fh.close();
    }
};

/**
 * Rilegge dal disco il file appena cifrato: l'auth tag deve tornare e il contenuto deve essere
 * identico a quello di partenza (`expectedSha256`). Costa una seconda passata sul file.
 */
export const verifyEncryptedFile = async (filePath: string, expectedSha256: string, key: Buffer) => {
    const hash = crypto.createHash("sha256");

    await pipeDecrypted(
        filePath,
        () =>
            new Writable({
                write(chunk: Buffer, _encoding, callback) {
                    hash.update(chunk);
                    callback();
                },
            }),
        key
    );

    if (hash.digest("hex") !== expectedSha256) {
        throw new BackupManagerError("Verifica del file cifrato non riuscita: il contenuto non corrisponde", 500);
    }
};

/**
 * Cifra `sourcePath` in `destPath`. Il nome finale compare solo a file completo, scritto su
 * disco e verificato: un errore (o un arresto) a metà lascia al più un `.partial`, che non
 * conta come backup.
 */
export const encryptArchiveFile = async (sourcePath: string, destPath: string): Promise<void> => {
    const key = await getOrCreateBackupKey();
    const iv = crypto.randomBytes(ivLength);
    const cipher = crypto.createCipheriv(algorithm, key, iv, { authTagLength: tagLength });
    const sourceHash = crypto.createHash("sha256");
    const partialPath = `${destPath}${partialSuffix}`;

    try {
        // `pipeline` chiude tutti i file anche in caso di errore (es. sorgente mancante).
        await pipeline(
            fs.createReadStream(sourcePath),
            async function* (source: AsyncIterable<Buffer>) {
                yield Buffer.concat([magic, iv]);

                for await (const chunk of source) {
                    sourceHash.update(chunk);
                    yield cipher.update(chunk);
                }

                // L'auth tag di GCM è disponibile solo a cifratura conclusa: va in coda.
                yield cipher.final();
                yield cipher.getAuthTag();
            },
            fs.createWriteStream(partialPath)
        );

        // I dati devono essere sul disco prima del rename, o un blackout lascerebbe il nome
        // finale su un file vuoto.
        const fh = await fs.promises.open(partialPath, "r+");

        try {
            await fh.sync();
        } finally {
            await fh.close();
        }

        await verifyEncryptedFile(partialPath, sourceHash.digest("hex"), key);
        await fs.promises.rename(partialPath, destPath);
    } catch (error) {
        await fs.promises.rm(partialPath, { force: true }).catch(() => {});
        throw error;
    }
};

export const decryptArchiveFile = async (sourcePath: string, destPath: string, keyOverride?: Buffer) => {
    const key = keyOverride ?? (await getOrCreateBackupKey());

    await pipeDecrypted(sourcePath, () => fs.createWriteStream(destPath), key);
};
