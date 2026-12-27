/**
 * Ripristino del database da un backup esistente o da un file caricato.
 */
import fs from "node:fs";
import path from "node:path";
import { BackupManagerError } from "./backupError";
import {
    buildArchiveFilePath,
    archiveDataEntry,
    archiveDumpEntry,
    backedUpDataEntries,
    getBackupDumpPath,
    getConfiguredOutputDir,
    isArchiveFileName,
    settingsDir,
} from "./backupFiles";
import { assertNoOperationInProgress, beginRestore, endRestore } from "./backupLock";
import { createBackupArchive, loadSqlDump, runTar } from "./backupProcess";
import { BackupDecryptAuthError, decryptArchiveFile, isEncryptedArchiveFile } from "./backupCrypto";
import { decodeBackupKeyOverride, readPreviousBackupKeys, setBackupKey } from "./backupKey";
import { readLastCustomerFileId, reserveCustomerFileIds, reserveNasCustomerFileIds } from "./customerFileIds";
import { getUpdateStatus } from "./updateManager";
import { findSecretsToReconfigure, loadState, persistState, toPublicState } from "./backupState";
import { clearUnreadableTwoFactorSecrets } from "./authManager";
import { findNonPlainEntry, findUnsafeTarEntry } from "./archiveSafety";
import { writeRestrictedSql } from "./restoreSql";
import { getCompanySettings } from "./companyManager";
import { invalidateJsonSettingsCaches } from "./jsonSettingsStore";
import { invalidateLogoCache } from "./logoManager";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db } from "../db";
import { resetNasCopyMarks } from "../db/queries/customerFile";

// Il dump riportato può essere di una versione più vecchia dello schema (e dei valori salvati,
// come i tipi e gli stati degli interventi): senza questo passo resterebbe così fino al
// prossimo riavvio del backend, e il codice attuale non ne riconoscerebbe i dati. Il tracking
// delle migrazioni sta nello schema `drizzle`, che il dump riporta insieme al resto, quindi il
// migrator applica esattamente quelle mancanti. La cartella è relativa alla cwd del processo
// (`/app` in produzione, `backend/` in sviluppo), come in `migrate.js`.
const runPendingMigrations = () => migrate(db, { migrationsFolder: path.resolve("drizzle") });

// Senza una chiave incollata si prova quella locale, poi quelle che un ripristino ha sostituito
// (`backup.key.previous`): la copia di sicurezza di quel ripristino è cifrata con una di loro.
const decryptArchive = async (sourcePath: string, targetPath: string, overrideKey?: Buffer) => {
    try {
        await decryptArchiveFile(sourcePath, targetPath, overrideKey);
    } catch (error) {
        if (!(error instanceof BackupDecryptAuthError) || overrideKey) {
            throw error;
        }

        for (const previousKey of await readPreviousBackupKeys()) {
            try {
                await decryptArchiveFile(sourcePath, targetPath, previousKey);
                return;
            } catch (previousError) {
                if (!(previousError instanceof BackupDecryptAuthError)) {
                    throw previousError;
                }
            }
        }

        throw error;
    }
};

/** Il campo dell'errore qui sotto: l'interfaccia lo riconosce e chiede la conferma. */
export const allowUnencryptedField = "allowUnencrypted";

// La firma della cifratura è l'unica prova che un archivio l'ha fatto questo programma e che nessuno
// l'ha modificato. Uno in chiaro può contenere qualsiasi SQL: si carica solo se chi ripristina lo dice.
const unencryptedBackupError = () =>
    new BackupManagerError(
        "Questo backup non è cifrato: chiunque può averlo modificato. Conferma che sai da dove viene.",
        400,
        allowUnencryptedField
    );

export const isEncryptedBackup = async (filePath: string, sourceFileName: string) =>
    isArchiveFileName(sourceFileName) && (await isEncryptedArchiveFile(filePath));

// Estrae l'archivio e restituisce dove trovare dump e impostazioni. Per il formato
// storico (.sql puro) non c'è nulla da estrarre e non ci sono impostazioni.
export const prepareRestoreSource = async (filePath: string, sourceFileName: string, backupKeyOverride?: string) => {
    if (!isArchiveFileName(sourceFileName)) {
        return { sqlPath: filePath, dataDir: null as string | null, newKey: undefined, cleanup: async () => {} };
    }

    const extractDir = path.join(settingsDir, `tmp-extract-${Date.now()}`);
    await fs.promises.mkdir(extractDir, { recursive: true });
    // La chiave incollata, se ha davvero decifrato l'archivio: diventa quella locale solo a
    // ripristino riuscito.
    let newKey: string | undefined;

    try {
        let tarSourcePath = filePath;

        if (await isEncryptedArchiveFile(filePath)) {
            const overrideKey = backupKeyOverride ? decodeBackupKeyOverride(backupKeyOverride) : undefined;
            tarSourcePath = path.join(extractDir, "archive.tar.gz");

            try {
                await decryptArchive(filePath, tarSourcePath, overrideKey);
            } catch (error) {
                if (!(error instanceof BackupDecryptAuthError)) {
                    throw error;
                }

                throw new BackupManagerError(
                    backupKeyOverride
                        ? "La chiave di backup inserita non è corretta per questo archivio"
                        : "Questo archivio è cifrato con una chiave diversa da quella presente su questo server. " +
                              "Se il backup proviene da un altro server, incolla qui la chiave di backup esportata da lì.",
                    400
                );
            }

            newKey = backupKeyOverride;
        }

        // Vedi archiveSafety.ts: un collegamento non deve arrivare sul disco, e se ci arriva
        // comunque non deve arrivare in `data/`.
        const unsafeEntry = findUnsafeTarEntry(await runTar(["-tvzf", tarSourcePath]));

        if (unsafeEntry) {
            throw new BackupManagerError(
                `Archivio non valido: contiene un collegamento, che un backup non ha mai (${unsafeEntry})`,
                400
            );
        }

        await runTar(["-xzf", tarSourcePath, "-C", extractDir]);

        const nonPlainEntry = await findNonPlainEntry(extractDir);

        if (nonPlainEntry) {
            throw new BackupManagerError(
                `Archivio non valido: contiene un collegamento, che un backup non ha mai (${nonPlainEntry})`,
                400
            );
        }
    } catch (error) {
        await fs.promises.rm(extractDir, { recursive: true, force: true }).catch(() => {});
        throw error;
    }

    const sqlPath = path.join(extractDir, archiveDumpEntry);

    try {
        await fs.promises.access(sqlPath);
    } catch {
        await fs.promises.rm(extractDir, { recursive: true, force: true }).catch(() => {});
        throw new BackupManagerError(`Archivio non valido: manca ${archiveDumpEntry}`, 400);
    }

    return {
        sqlPath,
        dataDir: path.join(extractDir, archiveDataEntry),
        newKey,
        cleanup: async () => {
            await fs.promises.rm(extractDir, { recursive: true, force: true }).catch(() => {});
        },
    };
};

// Mette `<voce>.restore-new` al posto della voce attuale, che torna dov'era se non riesce.
const swapIn = async (target: string) => {
    let hadCurrent = true;

    try {
        await fs.promises.rename(target, `${target}.restore-old`);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            throw error;
        }

        hadCurrent = false;
    }

    try {
        await fs.promises.rename(`${target}.restore-new`, target);
    } catch (error) {
        if (hadCurrent) {
            await fs.promises.rename(`${target}.restore-old`, target);
        }

        throw error;
    }

    // La voce nuova è al suo posto: se la vecchia non si cancella il ripristino è riuscito lo stesso.
    await fs.promises
        .rm(`${target}.restore-old`, { recursive: true, force: true })
        .catch((error: unknown) => console.error(`Impossibile eliminare ${target}.restore-old:`, error));
};

// Un processo morto fra i due `rename` di `swapIn` lascia la voce solo in `.restore-old`: va
// rimessa al suo posto prima che un nuovo ripristino ripulisca i resti.
const recoverInterruptedSwap = async (target: string) => {
    const isMissing = (error: unknown) => (error as NodeJS.ErrnoException).code === "ENOENT";

    try {
        await fs.promises.lstat(target);
    } catch (error) {
        if (!isMissing(error)) {
            throw error;
        }

        await fs.promises.rename(`${target}.restore-old`, target).catch((renameError: unknown) => {
            if (!isMissing(renameError)) {
                throw renameError;
            }
        });
    }
};

// Riporta le impostazioni dell'archivio in data/. `secret.key` non è nell'archivio
// e non viene toccata: quella presente sulla macchina resta valida.
//
// Prima si copiano tutte le voci accanto a quelle attuali, poi si scambiano con `rename`: se una
// copia fallisce (disco pieno) in data/ non è cambiato niente, e i contratti firmati restano.
const restoreDataEntries = async (dataDir: string) => {
    const staged: string[] = [];

    try {
        for (const entry of backedUpDataEntries) {
            const target = path.join(settingsDir, entry);
            await recoverInterruptedSwap(target);
            const source = path.join(dataDir, entry);

            try {
                await fs.promises.access(source);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code === "ENOENT") {
                    continue;
                }

                throw error;
            }

            // I resti di un ripristino interrotto si unirebbero alla copia.
            await fs.promises.rm(`${target}.restore-new`, { recursive: true, force: true });
            await fs.promises.rm(`${target}.restore-old`, { recursive: true, force: true });
            staged.push(target);
            await fs.promises.cp(source, `${target}.restore-new`, { recursive: true });
        }

        for (const target of staged) {
            await swapIn(target);
        }
    } catch (error) {
        for (const target of staged) {
            await fs.promises.rm(`${target}.restore-new`, { recursive: true, force: true }).catch(() => {});
        }

        throw error;
    }

    // I file sono cambiati sotto le cache in memoria: tutte, non una lista da tenere aggiornata.
    invalidateJsonSettingsCaches();
    invalidateLogoCache();
    // Ricaricati subito, non alla prima richiesta: i dati azienda portano il fuso orario, che il
    // processo deve adottare prima che lo scheduler dei backup calcoli il prossimo orario.
    await getCompanySettings();
};

// La copia di quello che sta per essere sovrascritto, per annullare il ripristino di un file
// valido ma sbagliato. Se non riesce si va avanti (un database rotto è proprio il caso in cui si
// ripristina), ma il messaggio finale lo dice.
const createSafetyBackup = async (): Promise<string | null> => {
    let freePath: string | null = null;

    try {
        // Mai sopra un archivio che c'è già, a partire da quello che si sta ripristinando: con lo
        // stesso secondo nel nome si passa al successivo.
        for (let time = Date.now(); freePath === null; time += 1000) {
            const candidate = buildArchiveFilePath(getConfiguredOutputDir(), new Date(time));

            try {
                await fs.promises.stat(candidate);
            } catch (error) {
                if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
                    throw error;
                }

                freePath = candidate;
            }
        }

        await createBackupArchive(freePath);
        return path.basename(freePath);
    } catch (error) {
        console.error("Copia di sicurezza prima del ripristino non riuscita:", error);

        // Un archivio scritto a metà sembrerebbe un backup buono.
        if (freePath) {
            await fs.promises.rm(freePath, { force: true }).catch(() => {});
        }

        return null;
    }
};

/** Anche per `restore-backup.js` (ripristino da terminale), che ha già il file su disco. */
export const performRestore = async (
    filePath: string,
    resetSchema: boolean,
    sourceFileName: string,
    backupKeyOverride?: string,
    allowUnencrypted = false
) => {
    let state = await loadState();

    // L'aggiornamento riavvia il backend: un ripristino a metà resterebbe a metà.
    if ((await getUpdateStatus()).state === "running") {
        throw new BackupManagerError("È in corso un aggiornamento: ripristina quando è terminato", 409);
    }

    // Prima di cominciare: una conferma che manca non è un ripristino fallito.
    if (!allowUnencrypted && !(await isEncryptedBackup(filePath, sourceFileName))) {
        throw unencryptedBackupError();
    }

    // Da qui a `beginRestore` nessun `await`: due richieste non devono passare entrambe.
    assertNoOperationInProgress();

    beginRestore();
    const now = new Date();
    let source: Awaited<ReturnType<typeof prepareRestoreSource>> | undefined;
    let restrictedSqlDir: string | null = null;
    let safetyFileName: string | null = null;
    let databaseReplaced = false;

    try {
        source = await prepareRestoreSource(filePath, sourceFileName, backupKeyOverride);

        // psql esegue la copia in modalità ristretta, non il dump così com'è: vedi restoreSql.ts.
        // Va preparata prima di svuotare lo schema, perché un errore qui non deve lasciare il
        // database vuoto.
        restrictedSqlDir = await fs.promises.mkdtemp(path.join(settingsDir, "tmp-sql-"));
        const restrictedSqlPath = path.join(restrictedSqlDir, "restore.sql");
        await writeRestrictedSql(source.sqlPath, restrictedSqlPath);

        safetyFileName = await createSafetyBackup();
        // I file dei clienti su disco si chiamano come l'id: il dump riporta indietro la sequenza, e
        // gli upload successivi scriverebbero sopra quelli di altri. Vedi customerFileIds.ts.
        const lastCustomerFileId = await readLastCustomerFileId();

        // Reset e caricamento in una transazione sola: un errore lascia il database com'era.
        await loadSqlDump(restrictedSqlPath, resetSchema);
        databaseReplaced = true;
        // Un errore qui è un ripristino fallito, come uno di psql: il catch sotto lo registra.
        await runPendingMigrations();
        await reserveCustomerFileIds(lastCustomerFileId);

        if (source.dataDir) {
            await restoreDataEntries(source.dataDir);
            // Le impostazioni appena riportate hanno sostituito quelle in memoria:
            // i campi di esito vanno scritti sopra lo stato ripristinato.
            state = await loadState();
            // Su un server nuovo il NAS si conosce solo adesso: anche gli id delle copie che ci sono
            // già non vanno riusati. Non lancia mai (un NAS spento finisce solo nel log).
            await reserveNasCustomerFileIds();
        }

        const secretsToReconfigure = await findSecretsToReconfigure(state);
        // I segreti TOTP stanno nel dump appena caricato: se vengono da una macchina con un'altra
        // `secret.key` qui non si decifrano, e questo è il momento di toglierli (vedi
        // `clearUnreadableTwoFactorSecrets`), non il primo login di ognuno.
        const twoFactorCleared = await clearUnreadableTwoFactorSecrets();

        // Il caso tipico è un ripristino su una macchina nuova: i prossimi backup useranno la chiave
        // di quelli già sul NAS. Il ripristino è fatto, quindi un errore qui è solo un avviso.
        let keyNote: string | null = null;

        if (source.newKey) {
            try {
                if (await setBackupKey(source.newKey)) {
                    keyNote =
                        "La chiave di backup incollata è ora quella di questo server; " +
                        "quella di prima è in data/backup.key.previous.";
                    // Le copie dei file dei clienti sul NAS sono cifrate con la chiave di prima.
                    await resetNasCopyMarks().catch((error: unknown) =>
                        console.error("Azzeramento delle copie dei file sul NAS non riuscito:", error)
                    );
                }
            } catch (error) {
                console.error("Impossibile salvare la chiave di backup:", error);
                keyNote = "Non è stato possibile salvare la chiave di backup incollata.";
            }
        }

        state.lastRestoreAt = now.toISOString();
        state.lastRestoreStatus = "success";
        state.lastRestoreError = null;
        state.lastRestoreFileName = sourceFileName;
        await persistState(state);

        const notes = [
            safetyFileName
                ? `Il database di prima è salvato in ${safetyFileName}.`
                : "Attenzione: non è stato possibile salvare una copia del database di prima.",
            ...(keyNote ? [keyNote] : []),
            ...(secretsToReconfigure.length > 0 ? [`Reinserisci a mano: ${secretsToReconfigure.join(", ")}.`] : []),
            ...(twoFactorCleared.length > 0
                ? [`Verifica in due passaggi disattivata, da riattivare per: ${twoFactorCleared.join(", ")}.`]
                : []),
        ];

        return {
            ...(await toPublicState(state)),
            message: `Ripristino completato. ${notes.join(" ")}`,
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : "Errore durante il ripristino del database";
        state.lastRestoreAt = now.toISOString();
        state.lastRestoreStatus = "failed";
        state.lastRestoreError = message;
        state.lastRestoreFileName = sourceFileName;

        // Se il dump è già stato caricato il database di prima non c'è più: va detto dove trovarlo.
        if (databaseReplaced && safetyFileName) {
            state.lastRestoreError = `${message}. Il database di prima è salvato in ${safetyFileName}.`;
            await persistState(state);
            throw new BackupManagerError(state.lastRestoreError, 500);
        }

        await persistState(state);
        throw error;
    } finally {
        endRestore();
        await source?.cleanup();

        if (restrictedSqlDir) {
            await fs.promises.rm(restrictedSqlDir, { recursive: true, force: true }).catch(() => {});
        }
    }
};

export const restoreBackupFromExisting = async (
    fileName: string,
    resetSchema: boolean,
    backupKeyOverride?: string,
    allowUnencrypted = false
) => {
    const filePath = await getBackupDumpPath(fileName);
    return performRestore(filePath, resetSchema, fileName, backupKeyOverride, allowUnencrypted);
};

const uploadedDumpNamePattern = /\.(sql|tar\.gz)$/i;

export const restoreBackupFromUpload = async (
    buffer: Buffer,
    originalFileName: string,
    resetSchema: boolean,
    backupKeyOverride?: string,
    allowUnencrypted = false
) => {
    if (!uploadedDumpNamePattern.test(originalFileName)) {
        throw new BackupManagerError("Il file caricato deve avere estensione .sql o .tar.gz", 400);
    }

    const tempDir = path.join(process.cwd(), "data", "tmp-restore");
    await fs.promises.mkdir(tempDir, { recursive: true });
    const suffix = isArchiveFileName(originalFileName) ? "tar.gz" : "sql";
    const tempFilePath = path.join(tempDir, `upload-${Date.now()}.${suffix}`);

    await fs.promises.writeFile(tempFilePath, buffer);

    try {
        return await performRestore(tempFilePath, resetSchema, originalFileName, backupKeyOverride, allowUnencrypted);
    } finally {
        await fs.promises.unlink(tempFilePath).catch(() => {});
    }
};
