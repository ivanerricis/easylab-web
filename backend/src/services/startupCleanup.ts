/**
 * Residui in chiaro (dump del database, file decifrati, file scritti a metà) di un processo ucciso
 * o di un blackout: chi li crea li toglie solo nel suo `finally`. Da chiamare all'avvio, prima che
 * qualcosa possa usare quelle cartelle. Si cancella solo ciò che ha esattamente questi nomi.
 *
 * `tmp-uploads` la svuota `checkCustomerFilesOnStartup`.
 */
import fs from "node:fs";
import path from "node:path";
import { leftoverAgeMs } from "./backupProcess";
import { customerFilesDir } from "./customerFiles";
import { signedContractsDir } from "./signedContractFiles";

const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

const removeMatching = (directory: string, matches: (name: string) => boolean) => {
    let names: string[];

    try {
        names = fs.readdirSync(directory);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            console.warn(`Pulizia dei file temporanei, ${directory} non leggibile:`, (error as Error).message);
        }

        return;
    }

    for (const name of names) {
        try {
            if (matches(name)) {
                fs.rmSync(path.join(directory, name), { recursive: true, force: true });
            }
        } catch (error) {
            console.warn(`Pulizia dei file temporanei, ${name} non rimosso:`, (error as Error).message);
        }
    }
};

export const removeLeftoverTempFiles = () => {
    const dataDir = path.join(process.cwd(), "data");

    removeMatching(dataDir, (name) => {
        // Può essere di `create-backup-archive.js`, un altro processo che gira ora: solo se vecchia.
        if (/^tmp-backup-\d+$/.test(name)) {
            return fs.statSync(path.join(dataDir, name)).mtimeMs < Date.now() - leftoverAgeMs;
        }

        return /^(tmp-extract-\d+|tmp-sql-[A-Za-z0-9]{6}|tmp-restore|tmp-nas)$/.test(name);
    });

    const customerTemp = new RegExp(`^\\d+\\.tmp-${uuid}$`);
    removeMatching(customerFilesDir(), (name) => customerTemp.test(name));

    const contractTemp = new RegExp(`^\\d+\\.pdf\\.tmp-${uuid}$`);
    removeMatching(signedContractsDir(), (name) => contractTemp.test(name));
};
