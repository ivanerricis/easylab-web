import { FileArchive, FolderInput, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = {
    count: number;
    onDownloadZip: () => void;
    onMove: () => void;
    onDelete: () => void;
    onClear: () => void;
};

/** Le azioni sui file e sulle cartelle selezionati. */
export const SelectionToolbar = ({ count, onDownloadZip, onMove, onDelete, onClear }: Props) => (
    <div
        role="toolbar"
        aria-label="Azioni sugli elementi selezionati"
        className="flex shrink-0 flex-wrap items-center gap-1 rounded-md border bg-muted/50 px-3 py-1 text-sm"
    >
        <span className="mr-auto font-medium">{count === 1 ? "1 selezionato" : `${count} selezionati`}</span>
        {/* Sul telefono solo le icone: con le scritte la barra andava su due righe. */}
        <Button
            variant="ghost"
            size="sm"
            className="max-sm:aspect-square max-sm:px-0"
            onClick={onDownloadZip}
            aria-label="Scarica ZIP"
        >
            <FileArchive className="size-4" />
            <span className="hidden sm:inline">Scarica ZIP</span>
        </Button>
        <Button
            variant="ghost"
            size="sm"
            className="max-sm:aspect-square max-sm:px-0"
            onClick={onMove}
            aria-label="Sposta"
        >
            <FolderInput className="size-4" />
            <span className="hidden sm:inline">Sposta</span>
        </Button>
        <Button
            variant="ghost"
            size="sm"
            className="text-destructive hover:text-destructive max-sm:aspect-square max-sm:px-0"
            onClick={onDelete}
            aria-label="Elimina"
        >
            <Trash2 className="size-4" />
            <span className="hidden sm:inline">Elimina</span>
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onClear} aria-label="Deseleziona tutto">
            <X className="size-4" />
        </Button>
    </div>
);
