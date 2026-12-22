import { useSyncExternalStore } from "react";

export type UploadProgress = {
    totalBytes: number;
    loadedBytes: number;
    totalFiles: number;
    doneFiles: number;
    /** Il primo file del gruppo in viaggio, per dire a che punto si è. */
    currentName: string;
};

type ActiveUpload = { progress: UploadProgress; controller: AbortController };

/**
 * I caricamenti in corso, uno per cliente, fuori dai componenti: cambiando pagina il tab File
 * si smonta ma il caricamento continua, e tornando sul cliente la barra riappare a che punto è.
 * Finché ce n'è uno, chiudere o ricaricare la scheda chiede conferma: il browser lo
 * interromperebbe senza dire niente.
 */
const uploads = new Map<number, ActiveUpload>();
const listeners = new Set<() => void>();
const finishedListeners = new Map<number, Set<() => void>>();

const emit = () => {
    for (const listener of listeners) {
        listener();
    }
};

const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    event.preventDefault();
    // I browser più vecchi vogliono anche returnValue; il testo non viene mostrato.
    event.returnValue = "";
};

const syncBeforeUnload = (wasActive: boolean) => {
    const isActive = uploads.size > 0;

    if (isActive && !wasActive) {
        window.addEventListener("beforeunload", handleBeforeUnload);
    } else if (!isActive && wasActive) {
        window.removeEventListener("beforeunload", handleBeforeUnload);
    }
};

export const beginUpload = (customerId: number, progress: UploadProgress): AbortController => {
    const wasActive = uploads.size > 0;
    const controller = new AbortController();
    uploads.set(customerId, { progress, controller });
    syncBeforeUnload(wasActive);
    emit();
    return controller;
};

export const updateUpload = (customerId: number, update: (previous: UploadProgress) => UploadProgress) => {
    const current = uploads.get(customerId);

    if (current) {
        uploads.set(customerId, { ...current, progress: update(current.progress) });
        emit();
    }
};

/** Toglie il caricamento e avvisa il tab File del cliente, se è aperto, di ricaricare l'elenco. */
export const endUpload = async (customerId: number) => {
    const wasActive = uploads.size > 0;
    uploads.delete(customerId);
    syncBeforeUnload(wasActive);
    emit();
    await Promise.all([...(finishedListeners.get(customerId) ?? [])].map((listener) => listener()));
};

export const cancelUpload = (customerId: number) => uploads.get(customerId)?.controller.abort();

export const isUploading = (customerId: number) => uploads.has(customerId);

/** Chi mostra i file del cliente si registra qui per ricaricarli alla fine del caricamento. */
export const onUploadFinished = (customerId: number, listener: () => Promise<unknown> | void) => {
    const wrapped = async () => {
        await listener();
    };
    const set = finishedListeners.get(customerId) ?? new Set();
    set.add(wrapped);
    finishedListeners.set(customerId, set);

    return () => {
        set.delete(wrapped);

        if (set.size === 0) {
            finishedListeners.delete(customerId);
        }
    };
};

const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
};

export const useUploadProgress = (customerId: number): UploadProgress | null =>
    useSyncExternalStore(subscribe, () => uploads.get(customerId)?.progress ?? null);

/** Solo per i test: riparte da zero tra un test e l'altro. */
export const resetCustomerFileUploadsForTests = () => {
    const wasActive = uploads.size > 0;
    uploads.clear();
    finishedListeners.clear();
    syncBeforeUnload(wasActive);
    emit();
};
