import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Folder, FolderInput, FolderTree, Save } from "lucide-react";
import CustomDialog from "@/components/dialogs/customDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiErrorMessage } from "@/lib/api";
import { listCustomerFolders, type CustomerFolderNode, type UploadConflictChoice } from "@/lib/api/customerFiles";
import { handleRadioGroupKeyDown, radioTabIndex } from "@/lib/radioGroup";
import { cn } from "@/lib/utils";

const invalidNameMessage = (name: string) => {
    const trimmed = name.trim();

    if (trimmed === "" || trimmed === "." || trimmed === "..") {
        return "Scrivi un nome";
    }

    if (/[\\/]/.test(trimmed)) {
        return "Il nome non può contenere / o \\";
    }

    return trimmed.length > 255 ? "Il nome è troppo lungo" : null;
};

type NameDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    label: string;
    initialName?: string;
    confirmLabel: string;
    /** Un suggerimento sotto il campo: "Diventerà Verbale.docx". */
    hint?: (name: string) => string | null;
    /** Se rifiuta (nome già usato), l'errore va in un avviso e il dialogo resta aperto. */
    onSubmit: (name: string) => Promise<unknown>;
};

/** Un nome solo: nuova cartella, nuovo file, rinomina. */
export const NameDialog = ({
    open,
    onOpenChange,
    title,
    label,
    initialName = "",
    confirmLabel,
    hint,
    onSubmit,
}: NameDialogProps) => {
    const [name, setName] = useState(initialName);
    const [isSaving, setIsSaving] = useState(false);
    const [wasOpen, setWasOpen] = useState(open);

    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setName(initialName);
        }
    }

    const error = invalidNameMessage(name);
    const hintText = hint && !error ? hint(name.trim()) : null;

    const handleConfirm = async () => {
        if (error || isSaving) {
            return;
        }

        try {
            setIsSaving(true);
            await onSubmit(name.trim());
            onOpenChange(false);
        } catch (caught) {
            toast.error(getApiErrorMessage(caught, "Operazione non riuscita"));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <CustomDialog
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            confirmLabel={confirmLabel}
            confirmIcon={Save}
            confirmDisabled={error !== null || isSaving}
            onCancel={() => onOpenChange(false)}
            onConfirm={() => void handleConfirm()}
            preventOutsideClose={isSaving}
            content={
                // Un `div`: il modulo (con l'Invio che conferma) è già quello di `CustomDialog`.
                <div className="grid gap-1 pb-4">
                    <Label htmlFor="customer-file-name" className="text-lg">
                        {label}
                    </Label>
                    <Input
                        id="customer-file-name"
                        value={name}
                        onChange={(event) => setName(event.target.value)}
                        maxLength={255}
                        autoComplete="off"
                        autoFocus
                        // Il nome si sceglie tutto, compresa l'estensione: niente correzioni automatiche.
                        autoCorrect="off"
                        spellCheck={false}
                    />
                    {hintText ? <p className="text-sm text-muted-foreground">{hintText}</p> : null}
                </div>
            }
        />
    );
};

type MoveDialogProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    customerId: number;
    /** "Sposta «Foto»". */
    title: string;
    /** La cartella in cui sta ora: non si offre come destinazione. */
    currentFolderId: number | null;
    /** Spostando cartelle: loro e le loro sottocartelle non sono destinazioni possibili. */
    movingFolderIds?: number[];
    onMove: (targetFolderId: number | null) => Promise<unknown>;
};

type FolderRow = { id: number | null; name: string; depth: number };

/** L'albero delle cartelle in righe, con la profondità per il rientro. */
const flattenFolders = (folders: CustomerFolderNode[], excludeIds: number[] = []): FolderRow[] => {
    const children = new Map<number | null, CustomerFolderNode[]>();

    for (const folder of folders) {
        children.set(folder.parentId, [...(children.get(folder.parentId) ?? []), folder]);
    }

    const rows: FolderRow[] = [{ id: null, name: "File del cliente (cartella principale)", depth: 0 }];
    const visit = (parentId: number | null, depth: number) => {
        for (const folder of children.get(parentId) ?? []) {
            if (excludeIds.includes(folder.id)) {
                continue;
            }

            rows.push({ id: folder.id, name: folder.name, depth });
            visit(folder.id, depth + 1);
        }
    };

    visit(null, 1);
    return rows;
};

/** Dove spostare un file o una cartella: l'albero di tutte le cartelle del cliente. */
export const MoveDialog = ({
    open,
    onOpenChange,
    customerId,
    title,
    currentFolderId,
    movingFolderIds,
    onMove,
}: MoveDialogProps) => {
    const [folders, setFolders] = useState<CustomerFolderNode[] | null>(null);
    const [target, setTarget] = useState<number | null | undefined>(undefined);
    const [isSaving, setIsSaving] = useState(false);
    // In un ref: chi apre il dialogo passa spesso una funzione nuova a ogni render, e come
    // dipendenza dell'effetto farebbe ricaricare le cartelle di continuo.
    const onOpenChangeRef = useRef(onOpenChange);

    useEffect(() => {
        onOpenChangeRef.current = onOpenChange;
    });

    useEffect(() => {
        if (!open) {
            return;
        }

        // Il dialogo si monta aperto e si smonta chiuso (vedi chi lo usa): lo stato parte già vuoto.
        let cancelled = false;
        listCustomerFolders(customerId).then(
            (rows) => !cancelled && setFolders(rows),
            (error: unknown) => {
                if (!cancelled) {
                    toast.error(getApiErrorMessage(error, "Impossibile caricare le cartelle"));
                    onOpenChangeRef.current(false);
                }
            }
        );

        return () => {
            cancelled = true;
        };
    }, [open, customerId]);

    const rows = useMemo(() => (folders ? flattenFolders(folders, movingFolderIds) : []), [folders, movingFolderIds]);

    const enabledRows = rows.filter((row) => row.id !== currentFolderId);

    const handleConfirm = async () => {
        if (target === undefined || isSaving) {
            return;
        }

        try {
            setIsSaving(true);
            await onMove(target);
            onOpenChange(false);
        } catch (caught) {
            toast.error(getApiErrorMessage(caught, "Spostamento non riuscito"));
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <CustomDialog
            open={open}
            onOpenChange={onOpenChange}
            title={title}
            description="Scegli la cartella di destinazione."
            confirmLabel="Sposta qui"
            confirmIcon={FolderInput}
            confirmDisabled={target === undefined || isSaving}
            onCancel={() => onOpenChange(false)}
            onConfirm={() => void handleConfirm()}
            preventOutsideClose={isSaving}
            content={
                <div
                    role="radiogroup"
                    aria-label="Cartella di destinazione"
                    onKeyDown={handleRadioGroupKeyDown}
                    className="grid gap-0.5 pb-4"
                >
                    {folders === null ? (
                        <p className="py-2 text-muted-foreground">Caricamento delle cartelle...</p>
                    ) : null}
                    {rows.map((row) => {
                        const isCurrent = row.id === currentFolderId;
                        const isSelected = row.id === target;

                        return (
                            <button
                                key={row.id ?? "root"}
                                type="button"
                                role="radio"
                                aria-checked={isSelected}
                                tabIndex={radioTabIndex(isSelected, target !== undefined, enabledRows.indexOf(row))}
                                disabled={isCurrent}
                                onClick={() => setTarget(row.id)}
                                style={{ paddingLeft: `${0.5 + row.depth * 1.25}rem` }}
                                className={cn(
                                    "flex min-h-10 items-center gap-2 rounded-md pr-2 text-left",
                                    "hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                                    "disabled:cursor-not-allowed disabled:opacity-50",
                                    isSelected && "bg-primary/10 font-medium text-primary"
                                )}
                            >
                                {row.id === null ? (
                                    <FolderTree className="size-4 shrink-0" />
                                ) : (
                                    <Folder className="size-4 shrink-0" />
                                )}
                                <span className="min-w-0 truncate">{row.name}</span>
                                {isCurrent ? (
                                    <span className="ml-auto text-sm text-muted-foreground">(qui ora)</span>
                                ) : null}
                            </button>
                        );
                    })}
                </div>
            }
        />
    );
};

type ConflictDialogProps = {
    open: boolean;
    /** I percorsi dei file che troverebbero già un file con lo stesso nome. */
    names: string[];
    onChoose: (choice: UploadConflictChoice | "skip" | "cancel") => void;
};

/** Prima di caricare: cosa fare dei file con un nome già presente, una scelta per tutti. */
export const ConflictDialog = ({ open, names, onChoose }: ConflictDialogProps) => {
    const shown = names.slice(0, 6);

    return (
        <CustomDialog
            open={open}
            onOpenChange={(next) => {
                if (!next) {
                    onChoose("cancel");
                }
            }}
            title={names.length === 1 ? "Un file c'è già" : `${names.length} file ci sono già`}
            description="Nella cartella c'è già un file con lo stesso nome. Cosa vuoi fare?"
            showConfirmButton={false}
            cancelLabel="Annulla il caricamento"
            onCancel={() => onChoose("cancel")}
            content={
                <div className="grid gap-4 pb-4">
                    <ul className="list-disc pl-5 text-sm break-all text-muted-foreground">
                        {shown.map((name) => (
                            <li key={name}>{name}</li>
                        ))}
                        {names.length > shown.length ? <li>e altri {names.length - shown.length}</li> : null}
                    </ul>
                    <div className="grid gap-2 sm:grid-cols-3">
                        <Button variant="destructive" onClick={() => onChoose("replace")}>
                            Sostituisci
                        </Button>
                        <Button variant="outline" onClick={() => onChoose("rename")}>
                            Tieni tutti e due
                        </Button>
                        <Button variant="outline" onClick={() => onChoose("skip")}>
                            Salta questi
                        </Button>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        «Tieni tutti e due» carica il nuovo con un numero nel nome, per esempio «offerta (2).pdf».
                    </p>
                </div>
            }
        />
    );
};
