import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFileSize } from "@/lib/utils";
import type { useCustomerFileUpload } from "../hooks/useCustomerFiles";

type Props = {
    progress: NonNullable<ReturnType<typeof useCustomerFileUpload>["progress"]>;
    onCancel: () => void;
};

/** L'avanzamento di un caricamento in corso, con «Annulla». */
export const UploadProgress = ({ progress, onCancel }: Props) => {
    const percent = progress.totalBytes > 0 ? Math.round((progress.loadedBytes / progress.totalBytes) * 100) : 0;

    return (
        <div className="flex shrink-0 items-center gap-3 rounded-md border bg-muted/50 p-2 text-sm">
            <div className="min-w-0 flex-1">
                <p className="truncate">
                    Caricamento {progress.doneFiles}/{progress.totalFiles} · {formatFileSize(progress.loadedBytes)} di{" "}
                    {formatFileSize(progress.totalBytes)}
                    {progress.currentName ? ` · ${progress.currentName}` : ""}
                </p>
                <div
                    role="progressbar"
                    aria-label="Avanzamento del caricamento"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    className="mt-1 h-2 overflow-hidden rounded-(--radius-pill) bg-muted"
                >
                    <div className="h-full bg-primary transition-[width]" style={{ width: `${percent}%` }} />
                </div>
            </div>
            <Button variant="ghost" size="sm" onClick={onCancel}>
                <X className="size-4" />
                Annulla
            </Button>
        </div>
    );
};
