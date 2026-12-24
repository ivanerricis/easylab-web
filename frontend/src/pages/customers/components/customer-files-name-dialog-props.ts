import type { CustomerFileDto, CustomerFolderDto, NewCustomerFileKind } from "@/lib/api/customerFiles";
import { newFileKinds } from "./customer-files-columns";

/** Perché si sta chiedendo un nome: un elemento nuovo o uno da rinominare. */
export type NameDialogState =
    | { mode: "newFolder" }
    | { mode: "newFile"; kind: NewCustomerFileKind }
    | { mode: "renameFolder"; folder: CustomerFolderDto }
    | { mode: "renameFile"; file: CustomerFileDto };

/** I testi di `NameDialog` per ogni caso. */
export const getNameDialogProps = (nameDialog: NameDialogState) => {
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
};
