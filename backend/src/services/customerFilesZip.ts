type ZipFolder = { id: number; name: string; parentId: number | null };
type ZipFile = { id: number; folderId: number | null; fileName: string };

export type ZipPlan = {
    /** I file da mettere nello ZIP, con il percorso dentro lo ZIP ("Foto/2024/a.jpg"). */
    files: { fileId: number; path: string }[];
    /** Le cartelle vuote, perché compaiano anche loro ("Foto/Vuota/"). */
    emptyFolders: string[];
};

/**
 * Un nome come segmento di un percorso nello ZIP. yazl rifiuta l'intero archivio per un "a:b" alla
 * radice (lo legge come un disco di Windows), per un "/" iniziale e per "..".
 */
const entryName = (name: string) => (/^\.{0,2}$/.test(name) ? "_" : name.replace(/[\\/:]/g, "_"));

/**
 * Cosa entra nello ZIP di una selezione: i file scelti alla radice dello ZIP, ogni cartella
 * scelta con tutto il suo contenuto sotto il suo nome. Ignora gli id che non sono del cliente.
 * Due voci con lo stesso percorso, anche solo dopo la pulizia dei nomi, restano distinte, con
 * " (2)" (nei file davanti all'estensione).
 */
export const planCustomerFilesZip = (
    folders: ZipFolder[],
    files: ZipFile[],
    selectedFileIds: number[],
    selectedFolderIds: number[]
): ZipPlan => {
    const childrenOf = new Map<number | null, ZipFolder[]>();
    const filesIn = new Map<number | null, ZipFile[]>();

    for (const folder of folders) {
        childrenOf.set(folder.parentId, [...(childrenOf.get(folder.parentId) ?? []), folder]);
    }

    for (const file of files) {
        filesIn.set(file.folderId, [...(filesIn.get(file.folderId) ?? []), file]);
    }

    const plan: ZipPlan = { files: [], emptyFolders: [] };
    const usedPaths = new Set<string>();
    const uniquePath = (wanted: string, isFolder = false) => {
        if (!usedPaths.has(wanted)) {
            usedPaths.add(wanted);
            return wanted;
        }

        const dot = wanted.lastIndexOf(".");
        const slash = wanted.lastIndexOf("/");
        const [stem, extension] =
            !isFolder && dot > slash + 1 ? [wanted.slice(0, dot), wanted.slice(dot)] : [wanted, ""];

        for (let index = 2; ; index++) {
            const candidate = `${stem} (${index})${extension}`;

            if (!usedPaths.has(candidate)) {
                usedPaths.add(candidate);
                return candidate;
            }
        }
    };

    const fileById = new Map(files.map((file) => [file.id, file]));
    const folderById = new Map(folders.map((folder) => [folder.id, folder]));

    for (const id of selectedFileIds) {
        const file = fileById.get(id);

        if (file) {
            plan.files.push({ fileId: file.id, path: uniquePath(entryName(file.fileName)) });
        }
    }

    const addFolder = (folder: ZipFolder, prefix: string, depth: number) => {
        // Le cartelle non formano cicli (il server lo impedisce), ma un limite costa poco.
        if (depth > 64) {
            return;
        }

        const folderPath = uniquePath(`${prefix}${entryName(folder.name)}`, true);
        const subfolders = childrenOf.get(folder.id) ?? [];
        const own = filesIn.get(folder.id) ?? [];

        if (subfolders.length === 0 && own.length === 0) {
            plan.emptyFolders.push(`${folderPath}/`);
            return;
        }

        for (const file of own) {
            plan.files.push({ fileId: file.id, path: uniquePath(`${folderPath}/${entryName(file.fileName)}`) });
        }

        for (const child of subfolders) {
            addFolder(child, `${folderPath}/`, depth + 1);
        }
    };

    for (const id of selectedFolderIds) {
        const folder = folderById.get(id);

        if (folder) {
            addFolder(folder, "", 0);
        }
    }

    return plan;
};
