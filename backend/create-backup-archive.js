// Crea un archivio di backup fuori dall'interfaccia web: lo usa scripts/update-server.sh prima di
// un aggiornamento, in un container usa e getta, cosi' funziona anche a backend fermo.
// Stampa il nome del file creato; esce con un codice diverso da zero se il backup non riesce.
// Usage: node create-backup-archive.js
const path = require('node:path');
const { getCompanySettings } = require('./dist/src/services/companyManager');
const { buildArchiveFilePath, getConfiguredOutputDir, pruneOldBackups } = require('./dist/src/services/backupFiles');
const { createBackupArchive } = require('./dist/src/services/backupProcess');
const { loadState } = require('./dist/src/services/backupState');

async function main() {
    // Caricare i dati azienda fa adottare al processo il fuso del laboratorio (TZ), come fa il
    // backend all'avvio: il nome del file segue la stessa ora degli altri backup.
    await getCompanySettings();

    const archivePath = buildArchiveFilePath(getConfiguredOutputDir(), new Date());
    await createBackupArchive(archivePath);

    // La solita conservazione. Se fallisce il backup c'è comunque: non è un errore.
    try {
        const { maxBackupsToKeep } = await loadState();
        await pruneOldBackups(getConfiguredOutputDir(), maxBackupsToKeep);
    } catch (error) {
        console.error(`Pulizia dei vecchi backup non riuscita: ${error instanceof Error ? error.message : error}`);
    }

    console.log(path.basename(archivePath));
}

// Uscita esplicita: un timer o una connessione aperti da un modulo lascerebbero l'aggiornamento
// ad aspettare un processo che ha gia' finito.
main().then(
    () => process.exit(0),
    (error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
);
