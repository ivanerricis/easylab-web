import { lazy, Suspense, useRef, useState, type HTMLAttributes } from "react";
import { toast } from "sonner";
import { Download, FolderInput, FolderOpen, Pencil, TextCursorInput, Trash2, Upload } from "lucide-react";
import EntityTable from "@/components/entity-table";
import ConfirmDeleteDialog from "@/components/dialogs/delete/confirmDeleteDialog";
import type { RowAction } from "@/components/row-actions";
import { Button } from "@/components/ui/button";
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
} from "@/lib/api/customerFiles";
import { getApiErrorMessage } from "@/lib/api";
import { uploadItemsFromFileList } from "@/lib/fileDrop";
import type { CustomerFilesState } from "../hooks/useCustomerFiles";
import { useCustomerFileUpload } from "../hooks/useCustomerFiles";
import { useCustomerFileDrag } from "../hooks/useCustomerFileDrag";
import { customerFileColumns, customerFilePhoneCard, itemCountLabel, type FileRow } from "./customer-files-columns";
import { ConflictDialog, MoveDialog, NameDialog } from "./customer-files-dialogs";
import { CustomerFilesHeader } from "./customer-files-header";
import { getNameDialogProps, type NameDialogState } from "./customer-files-name-dialog-props";
import { SelectionToolbar } from "./customer-files-selection-toolbar";
import { UploadProgress } from "./customer-files-upload-progress";

// L'editor porta con sé la libreria Markdown: si scarica solo alla prima apertura.
const CustomerFileEditorDialog = lazy(() => import("./customer-file-editor-dialog"));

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
    const [nameDialog, setNameDialog] = useState<NameDialogState | null>(null);
    const [moveState, setMoveState] = useState<MoveState | null>(null);
    const [editorFile, setEditorFile] = useState<CustomerFileDto | null>(null);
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

    const drag = useCustomerFileDrag({
        customerId,
        selectedRows,
        startUpload: upload.start,
        onMoved: async () => {
            clearSelection();
            await reload();
        },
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
            await drag.moveRows(moveState.items, target);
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
        onDragStart: (event) => drag.startRowDrag(event, row),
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
        ...(row.kind === "folder" ? drag.folderDropProps(row.folder.id, row.name) : {}),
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

    const nameDialogProps = nameDialog ? getNameDialogProps(nameDialog) : null;
    const progress = upload.progress;
    const isEmpty = listing !== null && rows.length === 0;

    return (
        <div
            // La cartella sotto un trascinamento (riga o briciola di pane) si colora.
            className="relative flex min-h-0 flex-1 flex-col gap-2 [&_[data-drop-over]]:bg-primary/15 [&_[data-drop-over]]:outline-2 [&_[data-drop-over]]:-outline-offset-2 [&_[data-drop-over]]:outline-primary"
            {...drag.pageProps}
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

            <CustomerFilesHeader
                folderId={folderId}
                path={listing?.path ?? []}
                isUploading={progress !== null}
                openFolder={openFolder}
                folderDropProps={drag.folderDropProps}
                onNewFolder={() => setNameDialog({ mode: "newFolder" })}
                onNewFile={(kind) => setNameDialog({ mode: "newFile", kind })}
                onUploadFiles={() => fileInputRef.current?.click()}
                onUploadFolder={() => folderInputRef.current?.click()}
            />

            {listing?.nasBackup === false ? (
                // Una riga e non un riquadro: chi carica non può farci niente se non è admin, ma deve
                // sapere che oggi non c'è una seconda copia.
                <p className="shrink-0 rounded-md border border-status-yellow/40 bg-status-yellow/10 px-3 py-2 text-sm">
                    La copia dei file sul NAS non è attiva: i file stanno solo sul server. Si attiva in Impostazioni →
                    Backup.
                </p>
            ) : null}

            {progress ? <UploadProgress progress={progress} onCancel={upload.cancel} /> : null}

            <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-auto">
                <EntityTable
                    tableKey="customer-files"
                    columns={customerFileColumns}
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
                    phoneCard={customerFilePhoneCard}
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
                <SelectionToolbar
                    count={selectedRows.length}
                    onDownloadZip={downloadSelectionZip}
                    onMove={() => setMoveState({ kind: "many", items: selectedRows })}
                    onDelete={() => deleteManyAction.open(selectedRows)}
                    onClear={clearSelection}
                />
            ) : null}

            {drag.isDragging ? (
                <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-lg border-2 border-dashed border-primary bg-primary/10 text-lg font-medium text-primary"
                >
                    Rilascia per caricare in {drag.dropFolderName ?? listing?.path.at(-1)?.name ?? "File del cliente"}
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
