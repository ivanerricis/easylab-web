import crypto from "node:crypto";
import fs from "node:fs";

/**
 * Scrive un file per intero o per niente: prima accanto, poi al posto dell'originale. Con una
 * scrittura diretta, uno spegnimento a metà lasciava un file troncato.
 *
 * `.tmp-` nel nome: gli archivi di backup saltano questi file.
 */
export const writeFileAtomically = async (filePath: string, content: string | Buffer, mode = 0o666) => {
    const tempPath = `${filePath}.tmp-${crypto.randomUUID()}`;

    try {
        const handle = await fs.promises.open(tempPath, "w", mode);

        try {
            await handle.writeFile(content);
            // Sul disco prima del rename: altrimenti dopo un blackout il nome nuovo può puntare a un file vuoto.
            await handle.sync();
        } finally {
            await handle.close();
        }

        await fs.promises.rename(tempPath, filePath);
    } catch (error) {
        await fs.promises.rm(tempPath, { force: true }).catch(() => {});
        throw error;
    }
};
