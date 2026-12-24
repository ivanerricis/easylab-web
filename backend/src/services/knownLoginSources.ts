/**
 * Gli indirizzi da cui ogni account è già entrato, conservati su disco: chi sbaglia apposta la
 * password di qualcuno non deve chiuderlo fuori anche dal laboratorio solo perché il server si è
 * riavviato (vedi `rememberLoginSource`). Non è nei backup: vale per questo server.
 */
import fs from "node:fs";
import path from "node:path";
import { writeFileAtomically } from "./atomicFile";
import { exportKnownLoginSources, restoreKnownLoginSources } from "./loginRateLimit";
import { runExclusive } from "./exclusive";

const dataDir = path.join(process.cwd(), "data");
const filePath = path.join(dataDir, "known-login-sources.json");

const isEntry = (value: unknown): value is [string, number] =>
    Array.isArray(value) && typeof value[0] === "string" && typeof value[1] === "number";

const readEntries = (): [string, number][] => {
    try {
        const parsed: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"));

        return Array.isArray(parsed) ? parsed.filter(isEntry) : [];
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
            console.warn("Indirizzi di accesso conosciuti non leggibili, si riparte da zero:", error);
        }

        return [];
    }
};

const save = () =>
    runExclusive("known-login-sources", async () => {
        try {
            await fs.promises.mkdir(dataDir, { recursive: true });
            // Nomi utente e indirizzi: leggibile solo dal processo.
            await writeFileAtomically(filePath, `${JSON.stringify(exportKnownLoginSources())}\n`, 0o600);
        } catch (error) {
            console.error("Salvataggio degli indirizzi di accesso conosciuti non riuscito:", error);
        }
    });

/** Da chiamare all'avvio, prima di accettare richieste. */
export const loadKnownLoginSources = () => {
    restoreKnownLoginSources(readEntries(), () => void save());
};
