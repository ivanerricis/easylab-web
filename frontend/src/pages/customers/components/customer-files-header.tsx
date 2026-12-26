import type { HTMLAttributes } from "react";
import { ChevronRight, FilePlus, FolderPlus, FolderUp, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { NewCustomerFileKind } from "@/lib/api/customerFiles";
import { newFileKinds } from "./customer-files-columns";

type Props = {
    folderId: number | null;
    path: { id: number; name: string }[];
    isUploading: boolean;
    openFolder: (folderId: number | null) => void;
    /** Rende una briciola di pane una destinazione del trascinamento. */
    folderDropProps: (targetId: number | null, targetName: string) => HTMLAttributes<HTMLElement>;
    onNewFolder: () => void;
    onNewFile: (kind: NewCustomerFileKind) => void;
    onUploadFiles: () => void;
    onUploadFolder: () => void;
};

/** Briciole di pane a sinistra, azioni a destra; sul telefono le azioni vanno a capo. */
export const CustomerFilesHeader = ({
    folderId,
    path,
    isUploading,
    openFolder,
    folderDropProps,
    onNewFolder,
    onNewFile,
    onUploadFiles,
    onUploadFolder,
}: Props) => (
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
            {path.map((segment, index) => (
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
                onClick={onNewFolder}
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
                        <DropdownMenuItem key={item.kind} onSelect={() => onNewFile(item.kind)}>
                            <item.icon />
                            {item.label} ({item.extension})
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        disabled={isUploading}
                        className="max-sm:aspect-square max-sm:px-0"
                        aria-label="Carica file o cartella"
                    >
                        <Upload className="size-4" />
                        <span className="hidden sm:inline">Carica</span>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-auto">
                    <DropdownMenuItem onSelect={onUploadFiles}>
                        <Upload />
                        Carica file
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={onUploadFolder}>
                        <FolderUp />
                        Carica una cartella intera
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    </div>
);
