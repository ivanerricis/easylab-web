import { useEffect, useRef, useState, type DragEvent, type HTMLAttributes } from "react";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/lib/api";
import { updateCustomerFile, updateCustomerFolder } from "@/lib/api/customerFiles";
import { collectDroppedFiles } from "@/lib/fileDrop";
import type { FileRow } from "../components/customer-files-columns";
import type { useCustomerFileUpload } from "./useCustomerFiles";

/**
 * Il tipo dei dati trascinati dall'elenco: distingue lo spostamento dai file del PC. Durante il
 * trascinamento il browser fa leggere solo i tipi, non i dati: per ogni cartella trascinata c'è
 * anche un tipo `…-folder-<id>`, così quella cartella non si offre come destinazione di se stessa.
 */
const internalDragType = "application/x-easylab-customer-file";
const draggedFolderType = (id: number) => `${internalDragType}-folder-${id}`;

type DraggedItem = { kind: "file" | "folder"; id: number; name: string };

const toDraggedItem = (row: FileRow): DraggedItem =>
    row.kind === "folder"
        ? { kind: "folder", id: row.folder.id, name: row.name }
        : { kind: "file", id: row.file.id, name: row.name };

/**
 * Il trascinamento nel tab File: file dal PC, da caricare nella cartella aperta o in quella su cui
 * si rilasciano, e righe dell'elenco, da spostare in un'altra cartella.
 */
export const useCustomerFileDrag = ({
    customerId,
    selectedRows,
    startUpload,
    onMoved,
}: {
    customerId: number;
    selectedRows: FileRow[];
    startUpload: ReturnType<typeof useCustomerFileUpload>["start"];
    /** Dopo uno spostamento, anche riuscito a metà. */
    onMoved: () => Promise<void>;
}) => {
    // Quanti elementi della pagina il trascinamento di file dal PC ha attraversato entrando: a zero
    // è uscito. Stato e non ref: si azzera anche dal rilascio su una cartella.
    const [dragDepth, setDragDepth] = useState(0);
    const isDragging = dragDepth > 0;
    // La cartella sotto il puntatore mentre si trascinano file dal PC: la dice la scritta sopra l'elenco.
    const [dropFolderName, setDropFolderName] = useState<string | null>(null);

    // Le righe della tabella sono in `memo`: una riga selezionata non si ridisegna quando se ne
    // selezionano altre. Il trascinamento legge la selezione di adesso da qui.
    const selectedRowsRef = useRef<FileRow[]>([]);

    useEffect(() => {
        selectedRowsRef.current = selectedRows;
    });

    const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
    const isInternalDrag = (event: DragEvent) => Array.from(event.dataTransfer.types).includes(internalDragType);

    const resetDragState = () => {
        setDragDepth(0);
        setDropFolderName(null);
    };

    /** Sposta uno o più elementi uno dopo l'altro (ognuno resta nel registro attività), poi un solo avviso. */
    const moveItems = async (items: DraggedItem[], targetId: number | null, targetName?: string) => {
        let moved = 0;
        let firstError: unknown = null;

        for (const item of items) {
            try {
                if (item.kind === "folder") {
                    await updateCustomerFolder(customerId, item.id, { parentId: targetId });
                } else {
                    await updateCustomerFile(customerId, item.id, { folderId: targetId });
                }

                moved += 1;
            } catch (caught) {
                firstError ??= caught;
            }
        }

        const where = targetName ? ` in «${targetName}»` : "";

        if (moved > 0) {
            toast.success(
                moved === 1 && items.length === 1
                    ? `«${items[0].name}» spostato${where}`
                    : `${moved} elementi spostati${where}`
            );
        }

        if (firstError) {
            const failed = items.length - moved;
            toast.error(
                `${failed === 1 ? "Un elemento non è stato spostato" : `${failed} elementi non sono stati spostati`}: ${getApiErrorMessage(firstError, "Spostamento non riuscito")}`
            );
        }

        await onMoved();
    };

    const dropOnFolder = async (event: DragEvent, targetId: number | null, targetName: string) => {
        if (isInternalDrag(event)) {
            let items: DraggedItem[];

            try {
                items = JSON.parse(event.dataTransfer.getData(internalDragType)) as DraggedItem[];
            } catch {
                return;
            }

            if (items.length > 0) {
                await moveItems(items, targetId, targetName);
            }

            return;
        }

        resetDragState();

        try {
            const items = await collectDroppedFiles(event.dataTransfer);

            if (items.length > 0) {
                await startUpload(items, targetId);
            }
        } catch {
            toast.error("Non è stato possibile leggere i file trascinati");
        }
    };

    /**
     * Una cartella (riga o briciola di pane) che accetta file dal PC, da caricare dentro di lei, e
     * file o cartelle dell'elenco, da spostarci. Si evidenzia con `data-drop-over`.
     *
     * Le righe della tabella sono in `memo` e tengono gli eventi del loro ultimo render: va bene,
     * perché cambiando cartella arriva un elenco nuovo e tutte le righe si ridisegnano.
     */
    const folderDropProps = (targetId: number | null, targetName: string): HTMLAttributes<HTMLElement> => ({
        onDragOver: (event) => {
            const types = Array.from(event.dataTransfer.types);
            const internal = types.includes(internalDragType);

            if (!internal && !types.includes("Files")) {
                return;
            }

            // Una cartella non si sposta dentro se stessa.
            if (internal && targetId !== null && types.includes(draggedFolderType(targetId))) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = internal ? "move" : "copy";
            event.currentTarget.setAttribute("data-drop-over", "");

            if (!internal) {
                setDropFolderName(targetName);
            }
        },
        onDragLeave: (event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) {
                return;
            }

            event.currentTarget.removeAttribute("data-drop-over");
            setDropFolderName(null);
        },
        onDrop: (event) => {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.removeAttribute("data-drop-over");
            void dropOnFolder(event, targetId, targetName);
        },
    });

    const handleDrop = async (event: DragEvent) => {
        event.preventDefault();
        resetDragState();

        try {
            const items = await collectDroppedFiles(event.dataTransfer);

            if (items.length > 0) {
                await startUpload(items);
            }
        } catch {
            toast.error("Non è stato possibile leggere i file trascinati");
        }
    };

    /** Inizia a trascinare una riga dell'elenco. */
    const startRowDrag = (event: DragEvent, row: FileRow) => {
        // Trascinando una riga selezionata si porta dietro tutta la selezione.
        const selected = selectedRowsRef.current;
        const rowsToMove = selected.some((item) => item.key === row.key) ? selected : [row];
        const items = rowsToMove.map(toDraggedItem);

        event.dataTransfer.setData(internalDragType, JSON.stringify(items));

        for (const item of items) {
            if (item.kind === "folder") {
                event.dataTransfer.setData(draggedFolderType(item.id), "1");
            }
        }

        event.dataTransfer.effectAllowed = "move";
    };

    /** Gli eventi della pagina intera: i file dal PC si caricano nella cartella aperta. */
    const pageProps: HTMLAttributes<HTMLElement> = {
        onDragEnter: (event) => {
            if (hasFiles(event)) {
                setDragDepth((depth) => depth + 1);
            }
        },
        onDragOver: (event) => {
            if (hasFiles(event)) {
                event.preventDefault();
                event.dataTransfer.dropEffect = "copy";
            }
        },
        onDragLeave: () => {
            setDragDepth((depth) => Math.max(0, depth - 1));
        },
        onDrop: (event) => void handleDrop(event),
    };

    return {
        isDragging,
        dropFolderName,
        pageProps,
        folderDropProps,
        startRowDrag,
        moveRows: (rows: FileRow[], targetId: number | null) => moveItems(rows.map(toDraggedItem), targetId),
    };
};
