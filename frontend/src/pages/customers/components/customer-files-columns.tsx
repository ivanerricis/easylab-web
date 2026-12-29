import { File, FileImage, FileSpreadsheet, FileText, Folder } from "lucide-react";
import type { EntityColumn } from "@/components/entity-table";
import type { CustomerFileDto, CustomerFolderDto, NewCustomerFileKind } from "@/lib/api/customerFiles";
import { formatDayLabel } from "@/lib/dayLabel";
import type { PhoneCard } from "@/lib/phoneCards";
import { cn, formatDateISO, formatDateTime, formatFileSize } from "@/lib/utils";

export type FileRow =
    | { kind: "folder"; key: string; name: string; folder: CustomerFolderDto }
    | { kind: "file"; key: string; name: string; file: CustomerFileDto };

export const newFileKinds: { kind: NewCustomerFileKind; label: string; extension: string; icon: typeof File }[] = [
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

export const itemCountLabel = (count: number) =>
    count === 0 ? "Vuota" : count === 1 ? "1 elemento" : `${count} elementi`;

export const customerFilePhoneCard = (row: FileRow): PhoneCard => {
    const day = (value: string) => formatDayLabel(formatDateISO(new Date(value)), "short");

    return row.kind === "folder"
        ? {
              title: row.name,
              icon: { component: Folder, className: "text-amber-500" },
              lines: [[itemCountLabel(row.folder.itemCount), day(row.folder.createdAt)]],
          }
        : {
              title: row.name,
              icon: { component: fileIcon(row.name), className: "text-muted-foreground" },
              lines: [
                  [
                      row.file.missing ? "Non disponibile" : null,
                      formatFileSize(row.file.sizeBytes),
                      day(row.file.uploadedAt),
                      row.file.uploadedByName,
                  ],
              ],
          };
};

export const customerFileColumns: EntityColumn<FileRow>[] = [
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
                        <span className="shrink-0 rounded-sm bg-destructive/15 px-1.5 text-xs font-medium text-destructive">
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
