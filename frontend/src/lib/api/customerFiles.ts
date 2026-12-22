import { api } from "./client";

/** Dimensione massima di un file: la stessa del server (`customerFileMaxBytes`), sotto i 100 MB di Cloudflare. */
export const customerFileMaxBytes = 99 * 1024 * 1024;
/**
 * Quanto può pesare una richiesta di caricamento: Cloudflare (piano free) rifiuta una richiesta
 * oltre 100 MB in tutto, non per file. Un file grande va da solo.
 */
export const uploadBatchMaxBytes = 95 * 1024 * 1024;
/** Quanti file al massimo in una richiesta: lo stesso limite di multer sul server. */
export const uploadBatchMaxFiles = 200;

/** I file che l'app apre e modifica (testo e Markdown); gli altri si scaricano. */
export const isEditableFileName = (fileName: string) => /\.(txt|md)$/i.test(fileName);
export const isMarkdownFileName = (fileName: string) => /\.md$/i.test(fileName);

export type CustomerFolderDto = { id: number; name: string; createdAt: string; itemCount: number };

export type CustomerFileDto = {
    id: number;
    folderId: number | null;
    fileName: string;
    sizeBytes: number;
    contentType: string | null;
    uploadedAt: string;
    uploadedByName: string | null;
    nasCopiedAt: string | null;
    /** Nel database ma non sul disco (ripristino di un backup più vecchio): non si scarica. */
    missing: boolean;
};

export type CustomerFolderListing = {
    /** Dalla radice alla cartella aperta, per le briciole di pane; vuoto alla radice. */
    path: { id: number; name: string }[];
    folders: CustomerFolderDto[];
    files: CustomerFileDto[];
    /** Se c'è la copia sul NAS: senza, i file stanno solo sul disco del server e il tab lo dice. */
    nasBackup?: boolean;
};

export type CustomerFolderNode = { id: number; name: string; parentId: number | null };

export type NewCustomerFileKind = "text" | "markdown" | "word" | "excel";

export type UploadConflictChoice = "replace" | "rename";

/** Un file da caricare con il suo percorso relativo alla cartella aperta ("Foto/2024/a.jpg"). */
export type UploadItem = { file: File; path: string };

const base = (customerId: number) => `/customers/${customerId}/files`;

export const listCustomerFiles = async (customerId: number, folderId: number | null, signal?: AbortSignal) =>
    (
        await api.get<CustomerFolderListing>(base(customerId), {
            params: folderId === null ? {} : { folderId },
            signal,
        })
    ).data;

export const listCustomerFolders = async (customerId: number) =>
    (await api.get<CustomerFolderNode[]>(`${base(customerId)}/folders`)).data;

/** Un file trovato dalla ricerca globale, con cliente e cartella per portarci dritti. */
export type CustomerFileSearchResult = {
    id: number;
    fileName: string;
    customerId: number;
    customerName: string | null;
    folderId: number | null;
    folderName: string | null;
    uploadedAt: string;
};

/** I file per nome in tutti i clienti, i più recenti prima: il gruppo «File» della ricerca globale. */
export const searchCustomerFiles = async ({
    search,
    pageSize,
    signal,
}: {
    search: string;
    pageSize: number;
    signal?: AbortSignal;
}) =>
    (await api.get<{ items: CustomerFileSearchResult[] }>("/customer-files", { params: { search, pageSize }, signal }))
        .data.items;

export const getCustomerFileCount = async (customerId: number, signal?: AbortSignal) =>
    (await api.get<{ count: number }>(`${base(customerId)}/count`, { signal })).data.count;

export const createCustomerFolder = async (customerId: number, name: string, parentId: number | null) =>
    (await api.post<CustomerFolderNode>(`${base(customerId)}/folders`, { name, parentId })).data;

export const updateCustomerFolder = async (
    customerId: number,
    folderId: number,
    changes: { name?: string; parentId?: number | null }
) => (await api.patch<CustomerFolderNode>(`${base(customerId)}/folders/${folderId}`, changes)).data;

export const deleteCustomerFolder = async (customerId: number, folderId: number) =>
    (await api.delete<{ deletedFiles: number }>(`${base(customerId)}/folders/${folderId}`)).data;

/** Gli indici dei percorsi che troverebbero già un file con lo stesso nome. */
export const findUploadConflicts = async (customerId: number, folderId: number | null, paths: string[]) =>
    (await api.post<{ conflicts: number[] }>(`${base(customerId)}/conflicts`, { folderId, paths })).data.conflicts;

/**
 * Divide i file in gruppi che stanno in una richiesta: al massimo `maxBytes` in tutto e
 * `maxFiles` file. Un file più grande del limite di gruppo va da solo.
 */
export const groupIntoBatches = <T extends { file: { size: number } }>(
    items: T[],
    maxBytes = uploadBatchMaxBytes,
    maxFiles = uploadBatchMaxFiles
) => {
    const batches: T[][] = [];
    let current: T[] = [];
    let currentBytes = 0;

    for (const item of items) {
        if (current.length > 0 && (currentBytes + item.file.size > maxBytes || current.length >= maxFiles)) {
            batches.push(current);
            current = [];
            currentBytes = 0;
        }

        current.push(item);
        currentBytes += item.file.size;
    }

    if (current.length > 0) {
        batches.push(current);
    }

    return batches;
};

export const uploadCustomerFiles = async (
    customerId: number,
    params: {
        folderId: number | null;
        items: UploadItem[];
        conflict?: UploadConflictChoice;
        onProgress?: (loadedBytes: number) => void;
        signal?: AbortSignal;
    }
) => {
    const formData = new FormData();
    // I campi di testo prima dei file: multer li legge nell'ordine in cui arrivano.
    formData.append("folderId", params.folderId === null ? "" : String(params.folderId));
    formData.append("paths", JSON.stringify(params.items.map((item) => item.path)));
    formData.append("conflict", params.conflict ?? "fail");

    for (const item of params.items) {
        formData.append("files", item.file, item.file.name);
    }

    return (
        await api.post<{ files: CustomerFileDto[] }>(base(customerId), formData, {
            signal: params.signal,
            onUploadProgress: (event) => params.onProgress?.(event.loaded),
        })
    ).data.files;
};

export const createCustomerFile = async (
    customerId: number,
    params: { kind: NewCustomerFileKind; name: string; folderId: number | null }
) => (await api.post<CustomerFileDto>(`${base(customerId)}/new`, params)).data;

export const getCustomerFileContent = async (customerId: number, fileId: number) =>
    (await api.get<{ file: CustomerFileDto; content: string }>(`${base(customerId)}/${fileId}/content`)).data;

/** Salva il testo: il server crea un file nuovo al posto del vecchio, con un id nuovo. */
export const saveCustomerFileContent = async (customerId: number, fileId: number, content: string) =>
    (
        await api.put<CustomerFileDto>(`${base(customerId)}/${fileId}/content`, content, {
            headers: { "Content-Type": "text/plain" },
        })
    ).data;

export const updateCustomerFile = async (
    customerId: number,
    fileId: number,
    changes: { fileName?: string; folderId?: number | null }
) => (await api.patch<CustomerFileDto>(`${base(customerId)}/${fileId}`, changes)).data;

export const deleteCustomerFile = async (customerId: number, fileId: number) =>
    (await api.delete<{ message: string }>(`${base(customerId)}/${fileId}`)).data;

/** L'indirizzo di scaricamento: il server risponde sempre come allegato. */
export const getCustomerFileDownloadUrl = (customerId: number, fileId: number) =>
    api.getUri({ url: `${base(customerId)}/${fileId}/download` });

/** Lo ZIP di file e cartelle scelti (le cartelle con tutto il contenuto). */
export const getCustomerFilesZipUrl = (customerId: number, fileIds: number[], folderIds: number[]) =>
    api.getUri({
        url: `${base(customerId)}/zip`,
        params: {
            ...(fileIds.length > 0 ? { files: fileIds.join(",") } : {}),
            ...(folderIds.length > 0 ? { folders: folderIds.join(",") } : {}),
        },
    });
