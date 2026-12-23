import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { getApiErrorMessage, getApiErrorStatus } from "@/lib/api";
import {
    customerFileMaxBytes,
    findUploadConflicts,
    getCustomerFileCount,
    groupIntoBatches,
    listCustomerFiles,
    uploadCustomerFiles,
    type CustomerFolderListing,
    type UploadConflictChoice,
    type UploadItem,
} from "@/lib/api/customerFiles";
import { formatFileSize } from "@/lib/utils";
import {
    beginUpload,
    cancelUpload,
    endUpload,
    isUploading,
    onUploadFinished,
    updateUpload,
    useUploadProgress,
    type UploadProgress,
} from "./customerFileUploads";

export type { UploadProgress } from "./customerFileUploads";

const folderParam = "cartella";

/**
 * Il contenuto della cartella aperta nel tab File del cliente. La cartella sta nell'indirizzo
 * (`?cartella=12`): ricaricare la pagina non riporta alla radice, e "Indietro" risale di una
 * cartella. Il numero dei file (per la tab) si carica sempre, il contenuto solo con il tab aperto.
 */
export const useCustomerFiles = (customerId: number, enabled: boolean) => {
    const [searchParams, setSearchParams] = useSearchParams();
    const rawFolder = Number(searchParams.get(folderParam));
    const folderId = Number.isInteger(rawFolder) && rawFolder > 0 ? rawFolder : null;

    const [listing, setListing] = useState<CustomerFolderListing | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isLoading, setIsLoading] = useState(false);
    const [count, setCount] = useState<number | undefined>(undefined);
    const requestRef = useRef(0);
    // La cartella a cui appartiene `listing`: durante un cambio non è ancora quella dell'indirizzo.
    const loadedFolderRef = useRef<number | null | undefined>(undefined);

    const openFolder = useCallback(
        (id: number | null, options: { replace?: boolean } = {}) => {
            setSearchParams(
                (previous) => {
                    const next = new URLSearchParams(previous);

                    if (id === null) {
                        next.delete(folderParam);
                    } else {
                        next.set(folderParam, String(id));
                    }

                    return next;
                },
                { replace: options.replace }
            );
        },
        [setSearchParams]
    );

    const reload = useCallback(async () => {
        const request = ++requestRef.current;
        setIsLoading(true);

        try {
            const result = await listCustomerFiles(customerId, folderId);

            if (request === requestRef.current) {
                loadedFolderRef.current = folderId;
                setListing(result);
                setError(null);
            }
        } catch (caught) {
            if (request !== requestRef.current) {
                return;
            }

            // La cartella dell'indirizzo non c'è più (eliminata da un collega): si torna alla radice.
            if (folderId !== null && getApiErrorStatus(caught) === 404) {
                toast.error("La cartella non esiste più");
                openFolder(null, { replace: true });
                return;
            }

            const message = getApiErrorMessage(caught, "Impossibile caricare i file del cliente");
            setError(message);

            if (loadedFolderRef.current === folderId) {
                // Un aggiornamento della stessa cartella: l'elenco resta, ma si dice che non è fresco.
                toast.error(message);
            } else {
                // Mai i file della cartella di prima sotto l'indirizzo di quella nuova: al loro
                // posto la tabella mostra l'errore con «Riprova».
                loadedFolderRef.current = undefined;
                setListing(null);
            }
        } finally {
            if (request === requestRef.current) {
                setIsLoading(false);
            }
        }
    }, [customerId, folderId, openFolder]);

    const reloadCount = useCallback(async () => {
        try {
            setCount(await getCustomerFileCount(customerId));
        } catch {
            // Il numero sulla tab è un di più: senza, la tab resta senza numero.
            setCount(undefined);
        }
    }, [customerId]);

    // Dentro una funzione asincrona, come in `useEntityDetail`: lo stato cambia a richiesta avviata.
    useEffect(() => {
        if (enabled) {
            void (async () => {
                await reload();
            })();
        }
    }, [enabled, reload]);

    useEffect(() => {
        void (async () => {
            await reloadCount();
        })();
    }, [reloadCount]);

    const reloadAll = useCallback(async () => {
        await Promise.all([reload(), reloadCount()]);
    }, [reload, reloadCount]);

    return { folderId, listing, error, isLoading, count, openFolder, reload: reloadAll };
};

export type CustomerFilesState = ReturnType<typeof useCustomerFiles>;

type PendingConflict = { items: UploadItem[]; conflictIndexes: number[]; targetFolderId: number | null };

/**
 * Il caricamento: scarta subito i file oltre 99 MB, chiede una volta cosa fare dei nomi già
 * presenti, poi manda i file a gruppi (al massimo 95 MB per richiesta, il limite di Cloudflare)
 * uno dopo l'altro, con l'avanzamento e la possibilità di annullare.
 */
export const useCustomerFileUpload = (customerId: number, folderId: number | null, onDone: () => Promise<unknown>) => {
    // Il caricamento vive fuori dal componente (customerFileUploads): cambiando pagina continua,
    // e tornando sul cliente la barra si ritrova a che punto è.
    const progress = useUploadProgress(customerId);
    const [pendingConflict, setPendingConflict] = useState<PendingConflict | null>(null);
    const onDoneRef = useRef(onDone);

    useEffect(() => {
        onDoneRef.current = onDone;
    }, [onDone]);

    // Alla fine ricarica l'elenco del tab File aperto in quel momento, non di quello che l'ha avviato.
    useEffect(() => onUploadFinished(customerId, () => onDoneRef.current()), [customerId]);

    const run = async (items: UploadItem[], targetFolderId: number | null, conflict?: UploadConflictChoice) => {
        const totalBytes = items.reduce((sum, item) => sum + item.file.size, 0);
        let doneBytes = 0;
        let doneFiles = 0;
        const controller = beginUpload(customerId, {
            totalBytes,
            loadedBytes: 0,
            totalFiles: items.length,
            doneFiles: 0,
            currentName: "",
        });
        const setProgress = (update: (previous: UploadProgress) => UploadProgress) => updateUpload(customerId, update);

        try {
            for (const batch of groupIntoBatches(items)) {
                const batchBytes = batch.reduce((sum, item) => sum + item.file.size, 0);
                const currentName = batch.length === 1 ? batch[0].path : `${batch[0].path} e altri ${batch.length - 1}`;

                setProgress((previous) => ({ ...previous, currentName }));
                await uploadCustomerFiles(customerId, {
                    folderId: targetFolderId,
                    items: batch,
                    conflict,
                    signal: controller.signal,
                    onProgress: (loaded) =>
                        setProgress((previous) => ({
                            ...previous,
                            loadedBytes: doneBytes + Math.min(loaded, batchBytes),
                        })),
                });
                doneBytes += batchBytes;
                doneFiles += batch.length;
                setProgress((previous) => ({ ...previous, loadedBytes: doneBytes, doneFiles }));
            }

            toast.success(items.length === 1 ? `«${items[0].path}» caricato` : `${items.length} file caricati`);
        } catch (error) {
            if (controller.signal.aborted) {
                toast.info(
                    doneFiles > 0
                        ? `Caricamento annullato: ${doneFiles} file erano già caricati`
                        : "Caricamento annullato"
                );
            } else {
                const already = doneFiles > 0 ? ` (${doneFiles} file caricati prima dell'errore)` : "";
                toast.error(`${getApiErrorMessage(error, "Caricamento non riuscito")}${already}`);
            }
        } finally {
            await endUpload(customerId);
        }
    };

    /** `targetFolderId`: di serie la cartella aperta; un'altra se i file sono rilasciati su una cartella. */
    const start = async (rawItems: UploadItem[], targetFolderId: number | null = folderId) => {
        if (isUploading(customerId)) {
            toast.error("Un caricamento è già in corso");
            return;
        }

        const tooBig = rawItems.filter((item) => item.file.size > customerFileMaxBytes);
        const items = rawItems.filter((item) => item.file.size <= customerFileMaxBytes);

        if (tooBig.length > 0) {
            toast.error(
                `${tooBig.length === 1 ? "Un file supera" : `${tooBig.length} file superano`} il limite di ${formatFileSize(customerFileMaxBytes)} e non ${tooBig.length === 1 ? "verrà caricato" : "verranno caricati"}: ${tooBig
                    .slice(0, 3)
                    .map((item) => item.path)
                    .join(", ")}${tooBig.length > 3 ? ", …" : ""}`
            );
        }

        if (items.length === 0) {
            return;
        }

        try {
            const conflictIndexes = await findUploadConflicts(
                customerId,
                targetFolderId,
                items.map((item) => item.path)
            );

            if (conflictIndexes.length > 0) {
                setPendingConflict({ items, conflictIndexes, targetFolderId });
                return;
            }
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Caricamento non riuscito"));
            return;
        }

        await run(items, targetFolderId);
    };

    const resolveConflict = (choice: UploadConflictChoice | "skip" | "cancel") => {
        const pending = pendingConflict;
        setPendingConflict(null);

        if (!pending || choice === "cancel") {
            return;
        }

        if (choice === "skip") {
            const skipped = new Set(pending.conflictIndexes);
            const rest = pending.items.filter((_, index) => !skipped.has(index));

            if (rest.length > 0) {
                void run(rest, pending.targetFolderId);
            }
            return;
        }

        void run(pending.items, pending.targetFolderId, choice);
    };

    return {
        progress,
        start,
        cancel: () => cancelUpload(customerId),
        conflictNames: pendingConflict
            ? pendingConflict.conflictIndexes.map((index) => pendingConflict.items[index].path)
            : [],
        isConflictOpen: pendingConflict !== null,
        resolveConflict,
    };
};
