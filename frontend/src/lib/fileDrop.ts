import type { UploadItem } from "./api/customerFiles";

/**
 * I file scelti con "Carica file" (solo il nome) o con "Carica cartella" (`webkitRelativePath`,
 * che comincia con il nome della cartella scelta e ne tiene la struttura).
 */
export const uploadItemsFromFileList = (files: FileList | File[]): UploadItem[] =>
    Array.from(files).map((file) => ({ file, path: file.webkitRelativePath || file.name }));

const readAllEntries = async (directory: FileSystemDirectoryEntry) => {
    const reader = directory.createReader();
    const entries: FileSystemEntry[] = [];

    // `readEntries` restituisce al più 100 voci per chiamata: si richiama finché non torna vuoto.
    for (;;) {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));

        if (batch.length === 0) {
            return entries;
        }

        entries.push(...batch);
    }
};

const collectEntry = async (entry: FileSystemEntry, prefix: string, out: UploadItem[]) => {
    if (entry.isFile) {
        const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
        out.push({ file, path: `${prefix}${file.name}` });
        return;
    }

    if (entry.isDirectory) {
        for (const child of await readAllEntries(entry as FileSystemDirectoryEntry)) {
            await collectEntry(child, `${prefix}${entry.name}/`, out);
        }
    }
};

/**
 * I file trascinati nella pagina, comprese le cartelle con tutto il loro contenuto. Le voci si
 * prendono subito, in modo sincrono: dopo il primo `await` il browser svuota `dataTransfer`.
 */
export const collectDroppedFiles = async (dataTransfer: DataTransfer): Promise<UploadItem[]> => {
    const entries = Array.from(dataTransfer.items)
        .filter((item) => item.kind === "file")
        .map((item) => item.webkitGetAsEntry?.() ?? null);

    if (entries.some((entry) => entry === null)) {
        return uploadItemsFromFileList(dataTransfer.files);
    }

    const out: UploadItem[] = [];

    for (const entry of entries as FileSystemEntry[]) {
        await collectEntry(entry, "", out);
    }

    return out;
};
