import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../db";
import { getLastIssuedFileId, getMaxFileId } from "../db/queries/customerFile";
import { parseSmbEncListing, runSmbClient, safeRemotePath, type SmbConnectionConfig } from "./backupSmb";
import { loadState, nasConfigFromState } from "./backupState";
import { customerFilesDir, setFileIdCollisionHandler } from "./customerFiles";
import { createJsonSettingsStore } from "./jsonSettingsStore";

/**
 * Gli id dei file dei clienti non si riusano mai: il file su disco e la copia sul NAS si chiamano
 * come l'id. Il ripristino di un backup più vecchio riporta indietro la sequenza, mentre i file
 * caricati dopo restano (servono se si ripristina quello più recente): senza rialzarla, il
 * caricamento successivo li sovrascriveva e un cliente vedeva il file di un altro.
 *
 * Gli id saltati si ricordano in `data/customer-file-reserved-ids.json`, che **non** è negli
 * archivi di backup: la pulizia del NAS (`customerFilesNas.ts`) non deve cancellarne le copie.
 */

export type ReservedRange = [from: number, to: number];

const reservedFileName = "customer-file-reserved-ids.json";
/** Il massimo della colonna `id`: un nome di file più grande non è un nostro file. */
const maxFileId = 2_147_483_647;
const nasListTimeoutMs = 15_000;

export const customerFilesRemoteDir = (config: SmbConnectionConfig) => {
    const base = safeRemotePath(config).replace(/[\\/]+$/, "");
    return base ? `${base}/customer-files` : "customer-files";
};

export const encName = (fileId: number) => `${fileId}.enc`;

/** Unisce gli intervalli sovrapposti o attaccati. */
export const mergeRanges = (ranges: ReservedRange[]) => {
    const merged: ReservedRange[] = [];

    for (const [from, to] of [...ranges].sort((a, b) => a[0] - b[0])) {
        const last = merged.at(-1);

        if (last && from <= last[1] + 1) {
            last[1] = Math.max(last[1], to);
        } else {
            merged.push([from, to]);
        }
    }

    return merged;
};

export const isReservedFileId = (ranges: ReservedRange[], fileId: number) =>
    ranges.some(([from, to]) => fileId >= from && fileId <= to);

const isRange = (range: unknown) =>
    Array.isArray(range) && range.length === 2 && range.every(Number.isInteger) && range[0] <= range[1];

// `valid` distingue un file letto dai predefiniti, che lo store dà anche quando non si legge.
const store = createJsonSettingsStore<{ ranges: ReservedRange[]; valid: boolean }>({
    fileName: reservedFileName,
    defaults: { ranges: [], valid: false },
    sanitize: ({ ranges }) => {
        if (!Array.isArray(ranges) || !ranges.every(isRange)) {
            throw new Error("intervalli di id non validi");
        }

        return { ranges, valid: true };
    },
    persistDefaults: false,
});

/** Gli intervalli prenotati, o null se il file c'è ma non si legge. */
export const readReservedRanges = async (): Promise<ReservedRange[] | null> => {
    const state = await store.load();

    if (state.valid) {
        return state.ranges;
    }

    try {
        await fs.promises.access(path.join(process.cwd(), "data", reservedFileName));
    } catch (error) {
        return (error as NodeJS.ErrnoException).code === "ENOENT" ? [] : null;
    }

    return null;
};

export const readLastCustomerFileId = async (): Promise<number> => {
    try {
        return await getLastIssuedFileId();
    } catch {
        return 0;
    }
};

const highestId = (names: Iterable<string>, pattern: RegExp) => {
    let highest = 0;

    for (const name of names) {
        const id = Number(pattern.exec(name)?.[1] ?? 0);

        if (id <= maxFileId && id > highest) {
            highest = id;
        }
    }

    return highest;
};

const highestLocalFileId = async () => {
    try {
        return highestId(await fs.promises.readdir(customerFilesDir()), /^(\d+)$/);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") {
            return 0;
        }

        throw error;
    }
};

/**
 * Porta la sequenza almeno a `candidate` (e al massimo di righe, file su disco e intervalli già
 * prenotati). Non l'abbassa mai, e se non c'è niente da alzare non scrive niente. Il blocco sulla
 * tabella ferma gli inserimenti (quindi `nextval`) e mette in fila le prenotazioni.
 *
 * `collidedId` è un id appena dato a un caricamento rifiutato perché il file c'era già: la
 * sequenza l'ha consumato (il rollback non la riporta indietro) e non ha una riga, quindi va
 * ricordato a parte, o la pulizia toglierebbe la sua copia dal NAS.
 */
const raiseSequence = async (candidate: number, collidedId?: number) => {
    const onDisk = await highestLocalFileId();

    await db.transaction(async (tx) => {
        await tx.execute(sql`set local lock_timeout = '10s'`);
        await tx.execute(sql`lock table customer_file in share row exclusive mode`);

        const current = await getLastIssuedFileId(tx);
        const ranges = await readReservedRanges();
        const highest = Math.min(
            maxFileId,
            Math.max(candidate, onDisk, await getMaxFileId(tx), ...(ranges ?? []).map(([, to]) => to))
        );

        const reserved: ReservedRange[] = collidedId === undefined ? [] : [[collidedId, collidedId]];

        if (highest > current) {
            reserved.push([current + 1, highest]);
        }

        if (reserved.length === 0) {
            return;
        }

        // Prima gli intervalli, poi la sequenza: un arresto in mezzo è innocuo. Con il file
        // illeggibile non si riscrive: uno nuovo dimenticherebbe gli intervalli vecchi e
        // riaprirebbe la pulizia; così resta ferma finché qualcuno non lo sistema.
        if (ranges === null) {
            console.warn(`${reservedFileName} non leggibile: la sequenza si alza senza aggiornarlo`);
        } else {
            await store.save({ ranges: mergeRanges([...ranges, ...reserved]), valid: true });
        }

        if (highest <= current) {
            return;
        }

        await tx.execute(sql`select setval('customer_file_id_seq', ${highest}::bigint, true)`);
        console.warn(`Id dei file dei clienti da ${current + 1} a ${highest} già usati: non verranno riassegnati`);
    });
};

/** Guarda anche il NAS (un server nuovo non ha file su disco). Se non risponde, solo nel log. */
export const reserveNasCustomerFileIds = async (config?: SmbConnectionConfig) => {
    try {
        const nas = config ?? (await nasConfigFromState(await loadState()));

        if (!nas) {
            return;
        }

        const listing = await runSmbClient(nas, `cd "${customerFilesRemoteDir(nas)}"; ls`, nasListTimeoutMs);
        const highest = highestId(parseSmbEncListing(listing).keys(), /^(\d+)\.enc$/);

        if (highest > 0) {
            await raiseSequence(highest);
        }
    } catch (error) {
        console.warn(
            "Id dei file dei clienti sul NAS non controllati:",
            error instanceof Error ? error.message : "errore sconosciuto"
        );
    }
};

/** Dopo un ripristino: `previousLastId` è quello letto con `readLastCustomerFileId` prima. */
export const reserveCustomerFileIds = async (previousLastId: number): Promise<void> => {
    await raiseSequence(previousLastId);
    await reserveNasCustomerFileIds();
};

/** All'avvio il NAS non si aspetta. */
export const reserveCustomerFileIdsOnStartup = async () => {
    await raiseSequence(0);
    void reserveNasCustomerFileIds();
};

setFileIdCollisionHandler((fileId) => {
    void raiseSequence(0, fileId).catch((error: unknown) => {
        console.error("Prenotazione degli id dei file dei clienti non riuscita:", error);
    });
});
