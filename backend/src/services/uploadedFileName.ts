/**
 * Il nome con cui mostrare un file caricato: senza percorso e senza caratteri di controllo, al
 * massimo 255 caratteri. Multer legge il nome come latin1, quindi si riconverte in UTF-8 per non
 * rovinare le lettere accentate (se la conversione rompe il testo, il nome era già giusto).
 */
export const cleanUploadedFileName = (originalName: string, fallback: string) => {
    const decoded = Buffer.from(originalName, "latin1").toString("utf8");
    const baseName = (decoded.includes("�") ? originalName : decoded).split(/[\\/]/).pop() ?? "";

    return cleanNameSegment(baseName) ?? fallback;
};

/**
 * Un nome di file o di cartella scritto dall'utente o preso da un percorso: senza caratteri di
 * controllo e spazi ai lati. Null se non resta un nome usabile ("", "." e "..").
 */
export const cleanNameSegment = (name: string): string | null => {
    const cleaned = name
        // eslint-disable-next-line no-control-regex
        .replace(/[\u0000-\u001f\u007f]/g, "")
        .trim()
        .slice(0, 255)
        .trim();

    return cleaned === "" || cleaned === "." || cleaned === ".." ? null : cleaned;
};
