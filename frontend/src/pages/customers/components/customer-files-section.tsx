import { lazy, Suspense, useEffect, useRef, useState, type DragEvent, type HTMLAttributes } from "react";
import { toast } from "sonner";
import {
    ChevronRight,
    Download,
    File,
    FileArchive,
    FileImage,
    FilePlus,
    FileSpreadsheet,
    FileText,
    Folder,
    FolderInput,
    FolderOpen,
    FolderPlus,
    FolderUp,
    Pencil,
    TextCursorInput,
    Trash2,
    Upload,
    X,
} from "lucide-react";
import EntityTable, { type EntityColumn } from "@/components/entity-table";
import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import type { RowAction } from "@/components/row-actions";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { usePendingAction } from "@/hooks/usePendingAction";
import {
    createCustomerFile,
    createCustomerFolder,
    deleteCustomerFile,
    deleteCustomerFolder,
    getCustomerFileDownloadUrl,
    getCustomerFilesZipUrl,
    isEditableFileName,
    updateCustomerFile,
    updateCustomerFolder,
    type CustomerFileDto,
    type CustomerFolderDto,
    type NewCustomerFileKind,
} from "@/lib/api/customerFiles";
import { getApiErrorMessage } from "@/lib/api";
import { collectDroppedFiles, uploadItemsFromFileList } from "@/lib/fileDrop";
import { cn, formatDateTime, formatFileSize } from "@/lib/utils";
import type { CustomerFilesState } from "../hooks/useCustomerFiles";
import { useCustomerFileUpload } from "../hooks/useCustomerFiles";
import { ConflictDialog, MoveDialog, NameDialog } from "./customer-files-dialogs";

// L'editor porta con sé la libreria Markdown: si scarica solo alla prima apertura.
const CustomerFileEditorDialog = lazy(() => import("./customer-file-editor-dialog"));

type FileRow =
    | { kind: "folder"; key: string; name: string; folder: CustomerFolderDto }
    | { kind: "file"; key: string; name: string; file: CustomerFileDto };

const newFileKinds: { kind: NewCustomerFileKind; label: string; extension: string; icon: typeof File }[] = [
    { kind: "text", label: "Testo", extension: ".txt", icon: FileText },
    { kind: "markdown", label: "Markdown", extension: ".md", icon: FileText },
    { kind: "word", label: "Word", extension: ".docx", icon: FileText },
    { kind: "excel", label: "Excel", extension: ".xlsx", icon: FileSpreadsheet },
];

const fileIcon = (fileName: string) => {
    const extension = fileName.split(".").pop()?.toLowerCase() ?? "";

    if (["jpg", "jpeg", "png", "gif", "webp", "heic", "bmp", "tif", "tiff", "svg"].includes(extension)) {
        return FileImage;
    }

    if (["xls", "xlsx", "csv", "ods"].includes(extension)) {
        return FileSpreadsheet;
    }

    if (["txt", "md", "doc", "docx", "odt", "pdf", "rtf"].includes(extension)) {
        return FileText;
    }

    return File;
};

const itemCountLabel = (count: number) => (count === 0 ? "Vuota" : count === 1 ? "1 elemento" : `${count} elementi`);

const columns: EntityColumn<FileRow>[] = [
    {
        key: "name",
        header: "Nome",
        hideable: false,
        cardSlot: "title",
        render: (row) => {
            const Icon = row.kind === "folder" ? Folder : fileIcon(row.name);

            return (
                <span className="flex min-w-0 items-center gap-2">
                    <Icon
                        aria-hidden="true"
                        className={cn(
                            "size-5 shrink-0",
                            row.kind === "folder" ? "text-amber-500" : "text-muted-foreground"
                        )}
                    />
                    <span className="min-w-0 break-all">{row.name}</span>
                    {row.kind === "file" && row.file.missing ? (
                        <span className="shrink-0 rounded bg-destructive/15 px-1.5 text-xs font-medium text-destructive">
                            Non disponibile
                        </span>
                    ) : null}
                </span>
            );
        },
    },
    {
        key: "size",
        header: "Dimensione",
        render: (row) =>
            row.kind === "folder" ? itemCountLabel(row.folder.itemCount) : formatFileSize(row.file.sizeBytes),
    },
    {
        key: "uploadedAt",
        header: "Data",
        render: (row) => formatDateTime(row.kind === "folder" ? row.folder.createdAt : row.file.uploadedAt),
    },
    {
        key: "uploadedBy",
        header: "Caricato da",
        render: (row) => (row.kind === "file" ? (row.file.uploadedByName ?? "-") : "-"),
    },
    {
        key: "actions",
        header: "Azioni",
        className: "text-right",
        // Le azioni sono fino a cinque: nella colonna stretta il solo ⋯ con il menu (anche col
        // tasto destro); sul telefono le card mostrano comunque tutti i pulsanti.
        hiddenByDefault: true,
        render: () => null,
    },
];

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

/** La selezione vale per la cartella in cui è stata fatta: aprendone un'altra riparte vuota. */
type SelectionState = { folderId: number | null; keys: Set<React.Key>; anchor: React.Key | null };
const noSelection: ReadonlySet<React.Key> = new Set();

const downloadFile = (customerId: number, file: CustomerFileDto) => {
    // Il server risponde come allegato: il browser scarica senza lasciare la pagina.
    const link = document.createElement("a");
    link.href = getCustomerFileDownloadUrl(customerId, file.id);
    link.download = file.fileName;
    link.rel = "noopener";
    document.body.append(link);
    link.click();
    link.remove();
};

type NameDialogState =
    | { mode: "newFolder" }
    | { mode: "newFile"; kind: NewCustomerFileKind }
    | { mode: "renameFolder"; folder: CustomerFolderDto }
    | { mode: "renameFile"; file: CustomerFileDto };

type MoveState =
    | { kind: "folder"; folder: CustomerFolderDto }
    | { kind: "file"; file: CustomerFileDto }
    | { kind: "many"; items: FileRow[] };

type CustomerFilesSectionProps = {
    customerId: number;
    customerName: string;
    files: CustomerFilesState;
};

/**
 * Il tab File della scheda cliente (carta Trello 102): cartelle con le briciole di pane, file
 * caricati dal PC (anche una cartella intera, o trascinati nella pagina), testi e Markdown da
 * scrivere nell'app, Word ed Excel vuoti da scaricare e completare.
 */
export const CustomerFilesSection = ({ customerId, customerName, files }: CustomerFilesSectionProps) => {
    const { folderId, listing, error, isLoading, openFolder, reload } = files;
    const upload = useCustomerFileUpload(customerId, folderId, reload);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const folderInputRef = useRef<HTMLInputElement>(null);
    // Quanti elementi della pagina il trascinamento di file dal PC ha attraversato entrando: a zero
    // è uscito. Stato e non ref: si azzera anche dal rilascio su una cartella.
    const [dragDepth, setDragDepth] = useState(0);
    const isDragging = dragDepth > 0;
    const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null);
    const [moveState, setMoveState] = useState<MoveState | null>(null);
    const [editorFile, setEditorFile] = useState<CustomerFileDto | null>(null);
    // La cartella sotto il puntatore mentre si trascinano file dal PC: la dice la scritta sopra l'elenco.
    const [dropFolderName, setDropFolderName] = useState<string | null>(null);
    const [selection, setSelection] = useState<SelectionState>({ folderId: null, keys: new Set(), anchor: null });

    const deleteAction = usePendingAction<FileRow, unknown>({
        run: (row) =>
            row.kind === "folder"
                ? deleteCustomerFolder(customerId, row.folder.id)
                : deleteCustomerFile(customerId, row.file.id),
        successMessage: (row) =>
            row.kind === "folder" ? `Cartella «${row.name}» eliminata` : `«${row.name}» eliminato`,
        errorMessage: "Eliminazione non riuscita",
        onDone: () => reload(),
    });

    const rows: FileRow[] = listing
        ? [
              ...listing.folders.map((folder) => ({
                  kind: "folder" as const,
                  key: `d${folder.id}`,
                  name: folder.name,
                  folder,
              })),
              ...listing.files.map((file) => ({
                  kind: "file" as const,
                  key: `f${file.id}`,
                  name: file.fileName,
                  file,
              })),
          ]
        : [];

    const selectedKeys = selection.folderId === folderId ? selection.keys : noSelection;
    // Solo le righe ancora presenti: dopo un'eliminazione o uno spostamento le chiavi vecchie restano.
    const selectedRows = rows.filter((row) => selectedKeys.has(row.key));
    const clearSelection = () => setSelection({ folderId, keys: new Set(), anchor: null });

    // Le righe della tabella sono in `memo`: una riga selezionata non si ridisegna quando se ne
    // selezionano altre. Il trascinamento legge la selezione di adesso da qui.
    const selectedRowsRef = useRef<FileRow[]>([]);

    useEffect(() => {
        selectedRowsRef.current = selectedRows;
    });

    const openRow = (row: FileRow) => {
        if (row.kind === "folder") {
            openFolder(row.folder.id);
        } else if (row.file.missing) {
            toast.error("Il file non è disponibile sul server: va recuperato dal NAS");
        } else if (isEditableFileName(row.file.fileName)) {
            setEditorFile(row.file);
        } else {
            downloadFile(customerId, row.file);
        }
    };

    const getRowActions = (row: FileRow): RowAction[] => {
        const common: RowAction[] = [
            {
                key: "rename",
                label: "Rinomina",
                ariaLabel: `Rinomina ${row.name}`,
                icon: TextCursorInput,
                onSelect: () =>
                    setNameDialog(
                        row.kind === "folder"
                            ? { mode: "renameFolder", folder: row.folder }
                            : { mode: "renameFile", file: row.file }
                    ),
            },
            {
                key: "move",
                label: "Sposta",
                ariaLabel: `Sposta ${row.name}`,
                icon: FolderInput,
                onSelect: () =>
                    setMoveState(
                        row.kind === "folder"
                            ? { kind: "folder", folder: row.folder }
                            : { kind: "file", file: row.file }
                    ),
            },
            {
                key: "delete",
                label: "Elimina",
                ariaLabel: `Elimina ${row.name}`,
                icon: Trash2,
                variant: "destructive",
                onSelect: () => deleteAction.open(row),
            },
        ];

        if (row.kind === "folder") {
            return [
                {
                    key: "open",
                    label: "Apri",
                    ariaLabel: `Apri la cartella ${row.name}`,
                    icon: FolderOpen,
                    onSelect: () => openRow(row),
                },
                ...common,
            ];
        }

        const available = !row.file.missing;

        return [
            ...(available && isEditableFileName(row.file.fileName)
                ? [
                      {
                          key: "edit",
                          label: "Modifica",
                          ariaLabel: `Modifica ${row.name}`,
                          icon: Pencil,
                          onSelect: () => setEditorFile(row.file),
                      },
                  ]
                : []),
            ...(available
                ? [
                      {
                          key: "download",
                          label: "Scarica",
                          ariaLabel: `Scarica ${row.name}`,
                          icon: Download,
                          onSelect: () => downloadFile(customerId, row.file),
                      },
                  ]
                : []),
            ...common,
        ];
    };

    const handleNameSubmit = async (name: string) => {
        if (!nameDialog) {
            return;
        }

        if (nameDialog.mode === "newFolder") {
            await createCustomerFolder(customerId, name, folderId);
            toast.success(`Cartella «${name}» creata`);
        } else if (nameDialog.mode === "newFile") {
            const created = await createCustomerFile(customerId, { kind: nameDialog.kind, name, folderId });
            toast.success(`«${created.fileName}» creato`);

            // Testo e Markdown si aprono subito per scriverli; Word ed Excel restano da scaricare.
            if (isEditableFileName(created.fileName)) {
                setEditorFile({ ...created, missing: false, uploadedByName: null });
            }
        } else if (nameDialog.mode === "renameFolder") {
            await updateCustomerFolder(customerId, nameDialog.folder.id, { name });
        } else {
            await updateCustomerFile(customerId, nameDialog.file.id, { fileName: name });
        }

        await reload();
    };

    const handleMove = async (target: number | null) => {
        if (!moveState) {
            return;
        }

        if (moveState.kind === "many") {
            await moveItems(moveState.items.map(toDraggedItem), target);
            return;
        }

        if (moveState.kind === "folder") {
            await updateCustomerFolder(customerId, moveState.folder.id, { parentId: target });
        } else {
            await updateCustomerFile(customerId, moveState.file.id, { folderId: target });
        }

        toast.success("Spostato");
        await reload();
    };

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

        clearSelection();
        await reload();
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
                await upload.start(items, targetId);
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

    /** Ctrl+clic aggiunge o toglie una riga, Maiusc+clic aggiunge le righe fino all'ultima scelta. */
    const selectByClick = (row: FileRow, range: boolean) =>
        setSelection((previous) => {
            const sameFolder = previous.folderId === folderId;
            const keys = new Set(sameFolder ? previous.keys : []);
            const anchor = sameFolder ? previous.anchor : null;
            const order = rows.map((item) => item.key);
            const from = anchor === null ? -1 : order.indexOf(String(anchor));
            const to = order.indexOf(row.key);

            if (range && from >= 0 && to >= 0) {
                for (const key of order.slice(Math.min(from, to), Math.max(from, to) + 1)) {
                    keys.add(key);
                }

                return { folderId, keys, anchor };
            }

            if (!keys.delete(row.key)) {
                keys.add(row.key);
            }

            return { folderId, keys, anchor: row.key };
        });

    const getRowProps = (row: FileRow): HTMLAttributes<HTMLTableRowElement> => ({
        draggable: true,
        onDragStart: (event) => {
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
        },
        onClickCapture: (event) => {
            if (!(event.ctrlKey || event.metaKey || event.shiftKey)) {
                return;
            }

            if (event.target instanceof HTMLElement && event.target.closest("a, button, input, [role=checkbox]")) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            selectByClick(row, event.shiftKey);
        },
        ...(row.kind === "folder" ? folderDropProps(row.folder.id, row.name) : {}),
    });

    const downloadSelectionZip = () => {
        const fileIds = selectedRows.flatMap((row) => (row.kind === "file" ? [row.file.id] : []));
        const folderIds = selectedRows.flatMap((row) => (row.kind === "folder" ? [row.folder.id] : []));
        const link = document.createElement("a");
        link.href = getCustomerFilesZipUrl(customerId, fileIds, folderIds);
        link.rel = "noopener";
        document.body.append(link);
        link.click();
        link.remove();
    };

    const deleteManyAction = usePendingAction<FileRow[], number>({
        run: async (items) => {
            let deleted = 0;
            let firstError: unknown = null;

            for (const row of items) {
                try {
                    await (row.kind === "folder"
                        ? deleteCustomerFolder(customerId, row.folder.id)
                        : deleteCustomerFile(customerId, row.file.id));
                    deleted += 1;
                } catch (caught) {
                    firstError ??= caught;
                }
            }

            if (deleted === 0 && firstError) {
                throw firstError;
            }

            if (firstError) {
                toast.error(
                    `${items.length - deleted} elementi non sono stati eliminati: ${getApiErrorMessage(firstError, "Eliminazione non riuscita")}`
                );
            }

            return deleted;
        },
        successMessage: (_items, deleted) => (deleted === 1 ? "1 elemento eliminato" : `${deleted} elementi eliminati`),
        errorMessage: "Eliminazione non riuscita",
        onDone: async () => {
            clearSelection();
            await reload();
        },
    });

    const handleDrop = async (event: DragEvent) => {
        event.preventDefault();
        resetDragState();

        try {
            const items = await collectDroppedFiles(event.dataTransfer);

            if (items.length > 0) {
                await upload.start(items);
            }
        } catch {
            toast.error("Non è stato possibile leggere i file trascinati");
        }
    };

    const nameDialogProps = (() => {
        if (!nameDialog) {
            return null;
        }

        switch (nameDialog.mode) {
            case "newFolder":
                return { title: "Nuova cartella", label: "Nome della cartella", confirmLabel: "Crea", initialName: "" };
            case "newFile": {
                const kind = newFileKinds.find((item) => item.kind === nameDialog.kind)!;

                return {
                    title: `Nuovo file ${kind.label}`,
                    label: "Nome del file",
                    confirmLabel: "Crea",
                    initialName: "",
                    hint: (name: string) =>
                        name
                            ? `Diventerà «${name.toLowerCase().endsWith(kind.extension) ? name : `${name}${kind.extension}`}»`
                            : null,
                };
            }
            case "renameFolder":
                return {
                    title: "Rinomina cartella",
                    label: "Nome della cartella",
                    confirmLabel: "Rinomina",
                    initialName: nameDialog.folder.name,
                };
            case "renameFile":
                return {
                    title: "Rinomina file",
                    label: "Nome del file",
                    confirmLabel: "Rinomina",
                    initialName: nameDialog.file.fileName,
                };
        }
    })();

    const progress = upload.progress;
    const percent =
        progress && progress.totalBytes > 0 ? Math.round((progress.loadedBytes / progress.totalBytes) * 100) : 0;
    const isEmpty = listing !== null && rows.length === 0;

    return (
        <div
            // La cartella sotto un trascinamento (riga o briciola di pane) si colora.
            className="relative flex min-h-0 flex-1 flex-col gap-2 [&_[data-drop-over]]:bg-primary/15 [&_[data-drop-over]]:outline-2 [&_[data-drop-over]]:-outline-offset-2 [&_[data-drop-over]]:outline-primary"
            onDragEnter={(event) => {
                if (hasFiles(event)) {
                    setDragDepth((depth) => depth + 1);
                }
            }}
            onDragOver={(event) => {
                if (hasFiles(event)) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                }
            }}
            onDragLeave={() => {
                setDragDepth((depth) => Math.max(0, depth - 1));
            }}
            onDrop={(event) => void handleDrop(event)}
        >
            <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                aria-hidden="true"
                tabIndex={-1}
                onChange={(event) => {
                    const items = event.target.files ? uploadItemsFromFileList(event.target.files) : [];
                    event.target.value = "";
                    void upload.start(items);
                }}
            />
            <input
                ref={folderInputRef}
                type="file"
                hidden
                aria-hidden="true"
                tabIndex={-1}
                // Attributo non standard (Chrome, Edge, Firefox, Safari): sceglie una cartella intera.
                {...{ webkitdirectory: "", directory: "" }}
                onChange={(event) => {
                    const items = event.target.files ? uploadItemsFromFileList(event.target.files) : [];
                    event.target.value = "";
                    void upload.start(items);
                }}
            />

            {/* Briciole di pane a sinistra, azioni a destra; sul telefono le azioni vanno a capo. */}
            <div className="flex shrink-0 flex-wrap items-center gap-2">
                <nav
                    aria-label="Percorso della cartella"
                    className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 text-sm"
                >
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 px-2"
                        onClick={() => openFolder(null)}
                        aria-current={folderId === null ? "page" : undefined}
                        disabled={folderId === null}
                        {...(folderId === null ? {} : folderDropProps(null, "File del cliente"))}
                    >
                        File del cliente
                    </Button>
                    {(listing?.path ?? []).map((segment, index, path) => (
                        <span key={segment.id} className="flex min-w-0 items-center gap-0.5">
                            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 max-w-48 px-2"
                                onClick={() => openFolder(segment.id)}
                                aria-current={index === path.length - 1 ? "page" : undefined}
                                disabled={index === path.length - 1}
                                {...(index === path.length - 1 ? {} : folderDropProps(segment.id, segment.name))}
                            >
                                <span className="truncate">{segment.name}</span>
                            </Button>
                        </span>
                    ))}
                </nav>

                <div className="ml-auto flex items-center gap-2">
                    {/* Sul telefono solo l'icona, e quadrati: con l'altezza da touch (44px) e la larghezza
                        del pulsante con testo erano 38×44. */}
                    <Button
                        variant="outline"
                        className="max-sm:aspect-square max-sm:px-0"
                        onClick={() => setNameDialog({ mode: "newFolder" })}
                        aria-label="Nuova cartella"
                    >
                        <FolderPlus className="size-4" />
                        <span className="hidden sm:inline">Nuova cartella</span>
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="outline"
                                className="max-sm:aspect-square max-sm:px-0"
                                aria-label="Nuovo file: testo, Markdown, Word o Excel"
                            >
                                <FilePlus className="size-4" />
                                <span className="hidden sm:inline">Nuovo file</span>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-auto">
                            {newFileKinds.map((item) => (
                                <DropdownMenuItem
                                    key={item.kind}
                                    onSelect={() => setNameDialog({ mode: "newFile", kind: item.kind })}
                                >
                                    <item.icon />
                                    {item.label} ({item.extension})
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                disabled={progress !== null}
                                className="max-sm:aspect-square max-sm:px-0"
                                aria-label="Carica file o cartella"
                            >
                                <Upload className="size-4" />
                                <span className="hidden sm:inline">Carica</span>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-auto">
                            <DropdownMenuItem onSelect={() => fileInputRef.current?.click()}>
                                <Upload />
                                Carica file
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={() => folderInputRef.current?.click()}>
                                <FolderUp />
                                Carica una cartella intera
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {listing?.nasBackup === false ? (
                // Una riga e non un riquadro: chi carica non può farci niente se non è admin, ma deve
                // sapere che oggi non c'è una seconda copia.
                <p className="shrink-0 rounded-md border border-status-yellow/40 bg-status-yellow/10 px-3 py-2 text-sm">
                    La copia dei file sul NAS non è attiva: i file stanno solo sul server. Si attiva in Impostazioni →
                    Backup.
                </p>
            ) : null}

            {progress ? (
                <div className="flex shrink-0 items-center gap-3 rounded-md border bg-muted/50 p-2 text-sm">
                    <div className="min-w-0 flex-1">
                        <p className="truncate">
                            Caricamento {progress.doneFiles}/{progress.totalFiles} ·{" "}
                            {formatFileSize(progress.loadedBytes)} di {formatFileSize(progress.totalBytes)}
                            {progress.currentName ? ` · ${progress.currentName}` : ""}
                        </p>
                        <div
                            role="progressbar"
                            aria-label="Avanzamento del caricamento"
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={percent}
                            className="mt-1 h-2 overflow-hidden rounded-full bg-muted"
                        >
                            <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
                        </div>
                    </div>
                    <Button variant="ghost" size="sm" onClick={upload.cancel}>
                        <X className="size-4" />
                        Annulla
                    </Button>
                </div>
            ) : null}

            <div className="scroll-hint-y min-h-0 flex-1 overflow-auto">
                <EntityTable
                    tableKey="customer-files"
                    columns={columns}
                    rows={rows}
                    getRowKey={(row) => row.key}
                    // Breve: la riga vuota non va a capo, e un testo lungo allargava la tabella.
                    emptyMessage={folderId === null ? "Nessun file per questo cliente." : "La cartella è vuota."}
                    getRowActions={getRowActions}
                    getRowProps={getRowProps}
                    selectedKeys={selectedKeys}
                    onSelectedKeysChange={(keys) =>
                        setSelection((previous) => {
                            // La casella appena accesa diventa il punto di partenza di Maiusc+clic.
                            const added = [...keys].find((key) => !selectedKeys.has(key));
                            return {
                                folderId,
                                keys,
                                anchor: added ?? (previous.folderId === folderId ? previous.anchor : null),
                            };
                        })
                    }
                    getRowSelectionLabel={(row) => `Seleziona ${row.name}`}
                    onRowOpen={openRow}
                    isInitialLoading={listing === null && isLoading}
                    isRefetching={listing !== null && isLoading}
                    loadError={error}
                    onRetry={() => void reload()}
                    skeletonRowCount={5}
                />
                {isEmpty ? (
                    <div className="flex flex-col items-center gap-2 py-3 text-center">
                        <Button variant="outline" onClick={() => fileInputRef.current?.click()}>
                            <Upload className="size-4" />
                            Carica file
                        </Button>
                        <p className="text-sm text-muted-foreground">
                            Oppure trascina qui file e cartelle dal computer.
                        </p>
                    </div>
                ) : null}
            </div>

            {/* Sotto l'elenco e non sopra: comparendo, sopra spostava le righe sotto il puntatore
                e il Ctrl+clic successivo cadeva sulla riga sbagliata. */}
            {selectedRows.length > 0 ? (
                <div
                    role="toolbar"
                    aria-label="Azioni sugli elementi selezionati"
                    className="flex shrink-0 flex-wrap items-center gap-1 rounded-md border bg-muted/50 px-3 py-1 text-sm"
                >
                    <span className="mr-auto font-medium">
                        {selectedRows.length === 1 ? "1 selezionato" : `${selectedRows.length} selezionati`}
                    </span>
                    {/* Sul telefono solo le icone: con le scritte la barra andava su due righe. */}
                    <Button
                        variant="ghost"
                        size="sm"
                        className="max-sm:aspect-square max-sm:px-0"
                        onClick={downloadSelectionZip}
                        aria-label="Scarica ZIP"
                    >
                        <FileArchive className="size-4" />
                        <span className="hidden sm:inline">Scarica ZIP</span>
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="max-sm:aspect-square max-sm:px-0"
                        onClick={() => setMoveState({ kind: "many", items: selectedRows })}
                        aria-label="Sposta"
                    >
                        <FolderInput className="size-4" />
                        <span className="hidden sm:inline">Sposta</span>
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive hover:text-destructive max-sm:aspect-square max-sm:px-0"
                        onClick={() => deleteManyAction.open(selectedRows)}
                        aria-label="Elimina"
                    >
                        <Trash2 className="size-4" />
                        <span className="hidden sm:inline">Elimina</span>
                    </Button>
                    <Button variant="ghost" size="icon-sm" onClick={clearSelection} aria-label="Deseleziona tutto">
                        <X className="size-4" />
                    </Button>
                </div>
            ) : null}

            {isDragging ? (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/10 text-lg font-medium text-primary"
                >
                    Rilascia per caricare in {dropFolderName ?? listing?.path.at(-1)?.name ?? "File del cliente"}
                </div>
            ) : null}

            {nameDialogProps ? (
                <NameDialog
                    open
                    onOpenChange={(open) => {
                        if (!open) {
                            setNameDialog(null);
                        }
                    }}
                    {...nameDialogProps}
                    onSubmit={handleNameSubmit}
                />
            ) : null}

            {moveState ? (
                <MoveDialog
                    open
                    onOpenChange={(open) => {
                        if (!open) {
                            setMoveState(null);
                        }
                    }}
                    customerId={customerId}
                    title={
                        moveState.kind === "many"
                            ? `Sposta ${moveState.items.length} elementi`
                            : `Sposta «${moveState.kind === "folder" ? moveState.folder.name : moveState.file.fileName}»`
                    }
                    currentFolderId={folderId}
                    movingFolderIds={
                        moveState.kind === "folder"
                            ? [moveState.folder.id]
                            : moveState.kind === "many"
                              ? moveState.items.flatMap((row) => (row.kind === "folder" ? [row.folder.id] : []))
                              : undefined
                    }
                    onMove={handleMove}
                />
            ) : null}

            <ConflictDialog
                open={upload.isConflictOpen}
                names={upload.conflictNames}
                onChoose={upload.resolveConflict}
            />

            <ConfirmDeleteDialog
                open={deleteAction.isOpen}
                onOpenChange={deleteAction.onOpenChange}
                title={deleteAction.pending?.kind === "folder" ? "Elimina cartella" : "Elimina file"}
                description={
                    deleteAction.pending?.kind === "folder"
                        ? `Eliminare la cartella «${deleteAction.pending.name}» di ${customerName} con tutto quello che contiene (${itemCountLabel(deleteAction.pending.folder.itemCount).toLowerCase()})?`
                        : deleteAction.pending
                          ? `Eliminare «${deleteAction.pending.name}» di ${customerName}?`
                          : "Eliminare questo elemento?"
                }
                isDeleting={deleteAction.isRunning}
                onConfirm={deleteAction.confirm}
            />

            <ConfirmDeleteDialog
                open={deleteManyAction.isOpen}
                onOpenChange={deleteManyAction.onOpenChange}
                title="Elimina gli elementi selezionati"
                description={
                    deleteManyAction.pending
                        ? `Eliminare ${deleteManyAction.pending.length} elementi di ${customerName}? Le cartelle si eliminano con tutto quello che contengono.`
                        : "Eliminare gli elementi selezionati?"
                }
                isDeleting={deleteManyAction.isRunning}
                onConfirm={deleteManyAction.confirm}
            />

            {editorFile ? (
                <Suspense fallback={null}>
                    <CustomerFileEditorDialog
                        customerId={customerId}
                        file={editorFile}
                        onClose={() => setEditorFile(null)}
                        onSaved={() => void reload()}
                    />
                </Suspense>
            ) : null}
        </div>
    );
};
