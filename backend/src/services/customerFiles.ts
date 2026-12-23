import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ApiError } from "./apiError";

/**
 * I file dei clienti, su disco: `data/customer-files/<id della riga>`. Nel database
 * (`customer_file`) ci sono nome, dimensione e cartella; qui solo i byte. Il nome su disco è
 * l'id, mai il nome scelto da chi carica: niente percorsi da controllare. Un id non cambia mai
 * contenuto (salvare un testo modificato crea un file nuovo), così la copia sul NAS di un id
 * resta sempre giusta.
 *
 * La cartella **non** è in `backedUpDataEntries`: ogni archivio giornaliero conservato avrebbe
 * una copia di tutti i file. Va sul NAS a parte, un file per volta (vedi CHANGELOG 2026-12-22).
 */
const customerFilesDirName = "customer-files";

export const customerFilesDir = () => path.join(process.cwd(), "data", customerFilesDirName);

/** Dove multer scrive i caricamenti, sullo stesso disco della cartella definitiva: poi basta un rename. */
export const customerFilesUploadDir = () => path.join(process.cwd(), "data", "tmp-uploads");

export const customerFilePath = (fileId: number) => path.join(customerFilesDir(), String(fileId));

export const ensureCustomerFileDirs = async () => {
    await fs.promises.mkdir(customerFilesDir(), { recursive: true });
    await fs.promises.mkdir(customerFilesUploadDir(), { recursive: true });
};

// Registrata da `customerFileIds.ts`, che usa questo modulo: così i due non si importano a vicenda.
let onFileIdCollision: (fileId: number) => void = () => {};

export const setFileIdCollisionHandler = (handler: (fileId: number) => void) => {
    onFileIdCollision = handler;
};

/**
 * Occupa il posto di un file nuovo senza mai sovrascrivere (`rename` lo farebbe in silenzio). Un
 * file già lì con un id appena dato vuol dire che la sequenza è tornata indietro (ripristino da
 * terminale senza riavvio): è il file di un altro. La prenotazione non si aspetta: chi chiama è
 * dentro la transazione che ha inserito la riga, e lei blocca la tabella.
 */
const claimCustomerFilePath = async (fileId: number) => {
    try {
        await (await fs.promises.open(customerFilePath(fileId), "wx")).close();
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
            throw error;
        }

        onFileIdCollision(fileId);
        throw new ApiError(
            "Sul server c'è già un altro file con lo stesso numero, che non è stato toccato. Riprova fra qualche secondo.",
            409
        );
    }
};

const renameIntoClaimedPath = async (sourcePath: string, fileId: number) => {
    await claimCustomerFilePath(fileId);

    try {
        await fs.promises.rename(sourcePath, customerFilePath(fileId));
    } catch (error) {
        await fs.promises.rm(customerFilePath(fileId), { force: true });
        throw error;
    }
};

/** Mette al suo posto un file caricato (già sul disco dei dati, quindi un rename e basta). */
export const moveUploadIntoPlace = async (uploadPath: string, fileId: number) => {
    await fs.promises.mkdir(customerFilesDir(), { recursive: true });
    await renameIntoClaimedPath(uploadPath, fileId);
};

/** Scrive un file creato nell'app: prima accanto, poi un rename, così non resta mai scritto a metà. */
export const writeCustomerFile = async (fileId: number, content: Buffer) => {
    await fs.promises.mkdir(customerFilesDir(), { recursive: true });
    const tempPath = `${customerFilePath(fileId)}.tmp-${crypto.randomUUID()}`;

    try {
        await fs.promises.writeFile(tempPath, content);
        await renameIntoClaimedPath(tempPath, fileId);
    } catch (error) {
        await fs.promises.rm(tempPath, { force: true });
        throw error;
    }
};

/** Dimensione del file su disco, o null se manca (per esempio dopo il ripristino di un backup più vecchio). */
export const statCustomerFile = async (fileId: number) => {
    try {
        return (await fs.promises.stat(customerFilePath(fileId))).size;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return null;
        }

        throw error;
    }
};

export const readCustomerFile = (fileId: number) => fs.promises.readFile(customerFilePath(fileId));

export const removeCustomerFiles = async (fileIds: number[]) => {
    for (const fileId of fileIds) {
        await fs.promises.rm(customerFilePath(fileId), { force: true });
    }
};

/**
 * All'avvio: svuota i caricamenti rimasti a metà (un riavvio durante un upload) e scrive nel log
 * i file su disco senza riga nel database. Questi **non** si cancellano: dopo il ripristino di
 * un backup più vecchio sono proprio i file caricati dopo, e ripristinando di nuovo quello più
 * recente tornerebbero a servire.
 */
export const checkCustomerFilesOnStartup = async (listAllFileIds: () => Promise<number[]>) => {
    await fs.promises.rm(customerFilesUploadDir(), { recursive: true, force: true });
    await ensureCustomerFileDirs();

    const known = new Set(await listAllFileIds());
    const orphans = (await fs.promises.readdir(customerFilesDir())).filter(
        (name) => /^\d+$/.test(name) && !known.has(Number(name))
    );

    if (orphans.length > 0) {
        console.warn(
            `File dei clienti su disco senza riga nel database (non cancellati): ${orphans.length} ` +
                `(${orphans.slice(0, 20).join(", ")}${orphans.length > 20 ? ", …" : ""})`
        );
    }
};
