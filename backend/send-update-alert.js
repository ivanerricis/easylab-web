// Avvisa per email che un aggiornamento ha lasciato l'applicazione ferma: lo usa
// scripts/update-server.sh in un container usa e getta quando la versione nuova non si avvia, e
// quindi non c'è un backend che possa scrivere lui. Senza email configurata non fa nulla.
// Usage: node send-update-alert.js "<messaggio>"
const { getCompanySettings } = require('./dist/src/services/companyManager');
const { sendAlertEmail } = require('./dist/src/services/alertEmail');

async function main() {
    const title = "Aggiornamento non riuscito: l'applicazione potrebbe essere ferma";
    const { name } = await getCompanySettings();

    await sendAlertEmail({ subject: `${title} - ${name}`, text: `${title}\n\n${process.argv[2] ?? ''}` });
}

main().then(
    () => process.exit(0),
    (error) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(1);
    }
);
