// Ripristina un backup fuori dall'interfaccia web: lo usa scripts/restore-db.sh, in un container usa e
// getta con il backend fermo. E' lo stesso codice del ripristino da Impostazioni > Backup, quindi con
// gli stessi controlli sull'archivio e sull'SQL.
//
// Dallo stdin: una riga con la chiave di backup (vuota = quella di questo server), poi il file. Cosi'
// la chiave non compare fra i processi, e il file puo' essere leggibile solo da chi lancia lo script.
// Usage: node restore-backup.js <nome-file> <dimensione-in-byte> [--reset]
const fs = require("node:fs");
const path = require("node:path");
const { getCompanySettings } = require("./dist/src/services/companyManager");
const { performRestore } = require("./dist/src/services/backupRestore");

const maxKeyLineLength = 1024;

/** Scrive in `filePath` quello che segue la prima riga dello stdin; restituisce la riga. */
async function receive(filePath) {
    const output = await fs.promises.open(filePath, "wx", 0o600);
    let head = Buffer.alloc(0);
    let keyLine = null;

    try {
        for await (const chunk of process.stdin) {
            if (keyLine !== null) {
                await output.writeFile(chunk);
                continue;
            }

            head = Buffer.concat([head, chunk]);
            const end = head.indexOf(10);

            if (end !== -1) {
                keyLine = head.subarray(0, end).toString("utf-8").trim();
                await output.writeFile(head.subarray(end + 1));
            } else if (head.length > maxKeyLineLength) {
                break;
            }
        }
    } finally {
        await output.close();
    }

    if (keyLine === null) {
        throw new Error("Dati di ingresso non validi");
    }

    return keyLine;
}

async function main() {
    const [fileName, size, ...flags] = process.argv.slice(2);

    if (!fileName || !/^(.+)\.(sql|tar\.gz)$/i.test(fileName) || !/^\d+$/.test(size ?? "")) {
        throw new Error("Uso: node restore-backup.js <nome.tar.gz|nome.sql> <byte> [--reset] [--allow-unencrypted]");
    }

    // Il fuso del laboratorio, come il backend all'avvio: ci si basa il nome della copia di sicurezza.
    await getCompanySettings();

    // Una delle cartelle che il backend svuota all'avvio, se questo processo venisse ucciso.
    const tempDir = path.join(process.cwd(), "data", "tmp-restore");
    await fs.promises.mkdir(tempDir, { recursive: true });
    const tempPath = path.join(tempDir, `terminal-${Date.now()}.${/\.sql$/i.test(fileName) ? "sql" : "tar.gz"}`);

    try {
        const backupKey = await receive(tempPath);

        if ((await fs.promises.stat(tempPath)).size !== Number(size)) {
            throw new Error("Il file non è arrivato per intero: il database non è stato toccato");
        }

        const { message } = await performRestore(
            tempPath,
            flags.includes("--reset"),
            fileName,
            backupKey || undefined,
            flags.includes("--allow-unencrypted")
        );
        console.log(message);
    } finally {
        await fs.promises.rm(tempPath, { force: true });
    }
}

// Uscita esplicita: il pool del database resterebbe aperto.
main().then(
    () => process.exit(0),
    (error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
);
