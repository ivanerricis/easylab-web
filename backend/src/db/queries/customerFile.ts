import { and, asc, count, eq, gt, inArray, isNotNull, isNull, lt, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { db } from "../index";
import { customerFileTable, customerFolderTable, customerTable, userTable } from "../schema";
import { ApiError } from "../../services/apiError";
import { customerName, personDisplayName } from "./personName";
import { containsTextAccentInsensitive } from "./search";

/**
 * Cartelle e file dei clienti (carta Trello 102). Qui solo il database: il contenuto dei file sta
 * su disco (`services/customerFiles.ts`). Un file eliminato prende `deleted_at` e da qui in poi è
 * invisibile a tutte le query dell'app: la riga resta solo per togliere la sua copia dal NAS.
 */

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Executor = typeof db | Transaction;

export const folderNotFoundMessage = "Cartella non trovata";
export const fileNotFoundMessage = "File non trovato";

const sameFolder = (column: PgColumn, folderId: number | null): SQL =>
    folderId === null ? isNull(column) : eq(column, folderId);

const activeFile = isNull(customerFileTable.deletedAt);

/** Il nome del cliente per il registro attività, o null se il cliente non esiste. */
export const getCustomerLabel = async (customerId: number): Promise<string | null> => {
    const [row] = await db
        .select({
            kind: customerTable.kind,
            companyName: customerTable.companyName,
            firstName: customerTable.firstName,
            lastName: customerTable.lastName,
        })
        .from(customerTable)
        .where(eq(customerTable.id, customerId));

    if (!row) {
        return null;
    }

    return row.kind === "company" && row.companyName ? row.companyName : personDisplayName(row.firstName, row.lastName);
};

export const getFolder = async (customerId: number, folderId: number, executor: Executor = db) => {
    const [row] = await executor
        .select()
        .from(customerFolderTable)
        .where(and(eq(customerFolderTable.id, folderId), eq(customerFolderTable.customerId, customerId)));

    return row ?? null;
};

/** Dalla radice alla cartella compresa, per le briciole di pane. */
export const getFolderPath = async (customerId: number, folderId: number) => {
    const result = await db.execute(sql`
        WITH RECURSIVE chain AS (
            SELECT id, parent_id, name, 0 AS depth
            FROM customer_folder
            WHERE id = ${folderId} AND customer_id = ${customerId}
            UNION ALL
            SELECT parent.id, parent.parent_id, parent.name, chain.depth + 1
            FROM customer_folder parent
            JOIN chain ON parent.id = chain.parent_id
        )
        SELECT id, name FROM chain ORDER BY depth DESC
    `);

    return (result.rows as { id: number; name: string }[]).map((row) => ({ id: Number(row.id), name: row.name }));
};

/** La cartella e tutte quelle che contiene, a qualsiasi profondità. */
const getFolderSubtreeIds = async (executor: Executor, customerId: number, folderId: number) => {
    const result = await executor.execute(sql`
        WITH RECURSIVE subtree AS (
            SELECT id FROM customer_folder WHERE id = ${folderId} AND customer_id = ${customerId}
            UNION
            SELECT child.id FROM customer_folder child JOIN subtree ON child.parent_id = subtree.id
        )
        SELECT id FROM subtree
    `);

    return (result.rows as { id: number }[]).map((row) => Number(row.id));
};

const fileColumns = {
    id: customerFileTable.id,
    folderId: customerFileTable.folderId,
    fileName: customerFileTable.fileName,
    sizeBytes: customerFileTable.sizeBytes,
    contentType: customerFileTable.contentType,
    uploadedAt: customerFileTable.uploadedAt,
    uploadedByName: userTable.username,
    nasCopiedAt: customerFileTable.nasCopiedAt,
};

export type CustomerFileRow = {
    id: number;
    folderId: number | null;
    fileName: string;
    sizeBytes: number;
    contentType: string | null;
    uploadedAt: Date;
    uploadedByName: string | null;
    nasCopiedAt: Date | null;
};

/** Cartelle e file di un livello (`folderId` null = radice), in ordine di nome. */
export const listFolderContents = async (customerId: number, folderId: number | null) => {
    const folders = await db
        .select({
            id: customerFolderTable.id,
            name: customerFolderTable.name,
            createdAt: customerFolderTable.createdAt,
            // Quanti elementi contiene, solo al primo livello: basta per dire "vuota" o "12 elementi".
            // Colonna scritta per intero: drizzle la renderebbe senza tabella, e dentro le
            // sottoquery "id" sarebbe quello della sottoquery.
            itemCount: sql<number>`(
                (SELECT count(*) FROM customer_folder sub WHERE sub.parent_id = "customer_folder"."id")
                + (SELECT count(*) FROM customer_file f WHERE f.folder_id = "customer_folder"."id" AND f.deleted_at IS NULL)
            )::int`,
        })
        .from(customerFolderTable)
        .where(and(eq(customerFolderTable.customerId, customerId), sameFolder(customerFolderTable.parentId, folderId)))
        .orderBy(asc(sql`lower(${customerFolderTable.name})`));

    const files: CustomerFileRow[] = await db
        .select(fileColumns)
        .from(customerFileTable)
        .leftJoin(userTable, eq(userTable.id, customerFileTable.uploadedBy))
        .where(
            and(
                eq(customerFileTable.customerId, customerId),
                sameFolder(customerFileTable.folderId, folderId),
                activeFile
            )
        )
        .orderBy(asc(sql`lower(${customerFileTable.fileName})`));

    return { folders, files };
};

/** Tutte le cartelle del cliente, per scegliere dove spostare un file o una cartella. */
export const listAllFolders = (customerId: number) =>
    db
        .select({ id: customerFolderTable.id, name: customerFolderTable.name, parentId: customerFolderTable.parentId })
        .from(customerFolderTable)
        .where(eq(customerFolderTable.customerId, customerId))
        .orderBy(asc(sql`lower(${customerFolderTable.name})`));

/** Tutti i file attivi del cliente, per preparare uno ZIP della selezione. */
export const listActiveFilesForZip = (customerId: number) =>
    db
        .select({
            id: customerFileTable.id,
            folderId: customerFileTable.folderId,
            fileName: customerFileTable.fileName,
        })
        .from(customerFileTable)
        .where(and(eq(customerFileTable.customerId, customerId), activeFile));

export const countActiveFiles = async (customerId: number, executor: Executor = db) => {
    const [row] = await executor
        .select({ count: count() })
        .from(customerFileTable)
        .where(and(eq(customerFileTable.customerId, customerId), activeFile));

    return row?.count ?? 0;
};

export const createFolder = async (customerId: number, parentId: number | null, name: string) => {
    const [row] = await db.insert(customerFolderTable).values({ customerId, parentId, name }).returning();

    return row;
};

/** Rinomina e/o sposta. Una cartella non può finire dentro sé stessa o una sua sottocartella. */
export const updateFolder = (
    customerId: number,
    folderId: number,
    changes: { name?: string; parentId?: number | null }
) =>
    db.transaction(async (tx) => {
        const folder = await getFolder(customerId, folderId, tx);

        if (!folder) {
            return null;
        }

        if (changes.parentId != null) {
            // Uno spostamento alla volta per cliente: due incrociati (A in B, B in A) passavano entrambi
            // il controllo e chiudevano le cartelle in un cerchio.
            await tx
                .select({ id: customerTable.id })
                .from(customerTable)
                .where(eq(customerTable.id, customerId))
                .for("no key update");
            const subtree = await getFolderSubtreeIds(tx, customerId, folderId);

            if (subtree.includes(changes.parentId)) {
                throw new ApiError(
                    "Una cartella non può essere spostata dentro sé stessa o una sua sottocartella.",
                    400
                );
            }
        }

        const [row] = await tx
            .update(customerFolderTable)
            .set(changes)
            .where(eq(customerFolderTable.id, folderId))
            .returning();

        return row;
    });

/**
 * Elimina la cartella con tutto ciò che contiene. I file prendono `deleted_at` e passano alla
 * radice prima che la cartella sparisca: la cascata della chiave esterna cancellerebbe anche le
 * loro righe, e con le righe il ricordo della copia da togliere dal NAS. Restituisce gli id dei
 * file, da cancellare dal disco dopo il commit.
 */
export const deleteFolder = (customerId: number, folderId: number) =>
    db.transaction(async (tx) => {
        const folder = await getFolder(customerId, folderId, tx);

        if (!folder) {
            return null;
        }

        const subtree = await getFolderSubtreeIds(tx, customerId, folderId);
        const files = await tx
            .update(customerFileTable)
            .set({ deletedAt: sql`coalesce(${customerFileTable.deletedAt}, now())`, folderId: null })
            .where(and(eq(customerFileTable.customerId, customerId), inArray(customerFileTable.folderId, subtree)))
            .returning({ id: customerFileTable.id });

        await tx.delete(customerFolderTable).where(eq(customerFolderTable.id, folderId));

        return { folder, fileIds: files.map((file) => file.id) };
    });

/**
 * La cartella `segments` dentro `parentId`, creando quelle che mancano (caricamento di una
 * cartella intera dal PC). Il nome si confronta senza maiuscole, come l'indice unico.
 */
export const ensureFolderPath = async (
    tx: Transaction,
    customerId: number,
    parentId: number | null,
    segments: string[]
) => {
    let current = parentId;

    for (const name of segments) {
        const [created] = await tx
            .insert(customerFolderTable)
            .values({ customerId, parentId: current, name })
            .onConflictDoNothing()
            .returning({ id: customerFolderTable.id });

        if (created) {
            current = created.id;
            continue;
        }

        const [existing] = await tx
            .select({ id: customerFolderTable.id })
            .from(customerFolderTable)
            .where(
                and(
                    eq(customerFolderTable.customerId, customerId),
                    sameFolder(customerFolderTable.parentId, current),
                    eq(sql`lower(${customerFolderTable.name})`, name.toLowerCase())
                )
            );

        if (!existing) {
            throw new ApiError(`Impossibile creare la cartella «${name}».`, 409);
        }

        current = existing.id;
    }

    return current;
};

export const findActiveFileByName = async (
    executor: Executor,
    customerId: number,
    folderId: number | null,
    fileName: string
) => {
    const [row] = await executor
        .select({ id: customerFileTable.id })
        .from(customerFileTable)
        .where(
            and(
                eq(customerFileTable.customerId, customerId),
                sameFolder(customerFileTable.folderId, folderId),
                eq(sql`lower(${customerFileTable.fileName})`, fileName.toLowerCase()),
                activeFile
            )
        );

    return row ?? null;
};

/** "offerta.pdf" occupato → "offerta (2).pdf", poi "(3)" e così via. */
export const nextFreeFileName = async (
    executor: Executor,
    customerId: number,
    folderId: number | null,
    fileName: string
) => {
    const dot = fileName.lastIndexOf(".");
    const [stem, extension] = dot > 0 ? [fileName.slice(0, dot), fileName.slice(dot)] : [fileName, ""];

    for (let attempt = 2; attempt < 1000; attempt += 1) {
        const suffix = ` (${attempt})`;
        const candidate = `${stem.slice(0, 255 - suffix.length - extension.length)}${suffix}${extension}`;

        if (!(await findActiveFileByName(executor, customerId, folderId, candidate))) {
            return candidate;
        }
    }

    throw new ApiError(`Troppi file con il nome «${fileName}» in questa cartella.`, 409);
};

export const insertFile = async (
    executor: Executor,
    values: {
        customerId: number;
        folderId: number | null;
        fileName: string;
        sizeBytes: number;
        contentType: string | null;
        uploadedBy: number | null;
    }
) => {
    const [row] = await executor.insert(customerFileTable).values(values).returning();

    return row;
};

export const getFile = async (customerId: number, fileId: number, executor: Executor = db) => {
    const [row] = await executor
        .select()
        .from(customerFileTable)
        .where(and(eq(customerFileTable.id, fileId), eq(customerFileTable.customerId, customerId), activeFile));

    return row ?? null;
};

export const updateFile = async (
    customerId: number,
    fileId: number,
    changes: { fileName?: string; folderId?: number | null }
) => {
    const [row] = await db
        .update(customerFileTable)
        .set(changes)
        .where(and(eq(customerFileTable.id, fileId), eq(customerFileTable.customerId, customerId), activeFile))
        .returning();

    return row ?? null;
};

export const softDeleteFile = async (customerId: number, fileId: number, executor: Executor = db) => {
    const [row] = await executor
        .update(customerFileTable)
        .set({ deletedAt: sql`now()` })
        .where(and(eq(customerFileTable.id, fileId), eq(customerFileTable.customerId, customerId), activeFile))
        .returning();

    return row ?? null;
};

/**
 * Quali dei percorsi (cartelle + nome del file, relativi a `folderId`) troverebbero già un file
 * con lo stesso nome: il frontend chiede una volta sola cosa farne, prima di caricare i byte.
 */
export const findUploadConflicts = async (customerId: number, folderId: number | null, paths: string[][]) => {
    const folderCache = new Map<string, number | null | undefined>();

    const resolveFolder = async (segments: string[]) => {
        let current: number | null = folderId;

        for (let depth = 0; depth < segments.length; depth += 1) {
            const key = segments
                .slice(0, depth + 1)
                .join("/")
                .toLowerCase();

            if (!folderCache.has(key)) {
                const [row] = await db
                    .select({ id: customerFolderTable.id })
                    .from(customerFolderTable)
                    .where(
                        and(
                            eq(customerFolderTable.customerId, customerId),
                            sameFolder(customerFolderTable.parentId, current),
                            eq(sql`lower(${customerFolderTable.name})`, segments[depth].toLowerCase())
                        )
                    );
                folderCache.set(key, row?.id);
            }

            const found = folderCache.get(key);

            if (found === undefined) {
                return undefined;
            }

            current = found;
        }

        return current;
    };

    const conflicts: number[] = [];

    for (const [index, segments] of paths.entries()) {
        const folder = await resolveFolder(segments.slice(0, -1));

        if (folder !== undefined && (await findActiveFileByName(db, customerId, folder, segments.at(-1) ?? ""))) {
            conflicts.push(index);
        }
    }

    return conflicts;
};

/** Tutti gli id con una riga, anche eliminati: i file su disco senza riga sono orfani. */
export const listAllFileIds = async () =>
    (await db.select({ id: customerFileTable.id }).from(customerFileTable)).map((row) => row.id);

// --- Copia sul NAS (services/customerFilesNas.ts) ---

/** I file da copiare sul NAS, in ordine di id e a blocchi: `afterId` è l'ultimo del blocco prima. */
export const listFilesPendingNasCopy = (afterId: number, limit: number) =>
    db
        .select({ id: customerFileTable.id, sizeBytes: customerFileTable.sizeBytes })
        .from(customerFileTable)
        .where(and(isNull(customerFileTable.nasCopiedAt), activeFile, gt(customerFileTable.id, afterId)))
        .orderBy(asc(customerFileTable.id))
        .limit(limit);

// `nas_copied_at` vale per una destinazione e una chiave. Quando cambiano, una copia partita prima
// non deve segnare niente: confrontare e poi scrivere non basta (l'azzeramento può infilarsi in
// mezzo), quindi segno e azzeramento vanno in fila e il segno controlla la "generazione".
let nasMarkGeneration = 0;
let nasMarkQueue: Promise<unknown> = Promise.resolve();

const inNasMarkOrder = <T>(task: () => Promise<T>) => {
    const result = nasMarkQueue.then(task);
    nasMarkQueue = result.catch(() => undefined);
    return result;
};

/** Da leggere **prima** della connessione al NAS, e da ripassare a `markFilesCopiedToNas`. */
export const getNasMarkGeneration = () => nasMarkGeneration;

/** La destinazione o la chiave sono cambiate: tutto va copiato di nuovo. */
export const resetNasCopyMarks = () => {
    nasMarkGeneration += 1;

    return inNasMarkOrder(async () => {
        await db.update(customerFileTable).set({ nasCopiedAt: null }).where(isNotNull(customerFileTable.nasCopiedAt));
    });
};

/** False se nel frattempo c'è stato un azzeramento: non ha segnato niente e la copia va interrotta. */
export const markFilesCopiedToNas = (fileIds: number[], copiedAt: Date, generation = nasMarkGeneration) =>
    inNasMarkOrder(async () => {
        if (generation !== nasMarkGeneration) {
            return false;
        }

        if (fileIds.length > 0) {
            await db
                .update(customerFileTable)
                .set({ nasCopiedAt: copiedAt })
                .where(inArray(customerFileTable.id, fileIds));
        }

        return true;
    });

/** I file attivi segnati come copiati, per il confronto con quello che c'è davvero sul NAS. */
export const listActiveCopiedFileIds = async () =>
    (
        await db
            .select({ id: customerFileTable.id })
            .from(customerFileTable)
            .where(and(activeFile, isNotNull(customerFileTable.nasCopiedAt)))
    ).map((row) => row.id);

export const clearNasCopyMarks = async (fileIds: number[]) => {
    if (fileIds.length === 0) {
        return;
    }

    await inNasMarkOrder(async () => {
        await db.update(customerFileTable).set({ nasCopiedAt: null }).where(inArray(customerFileTable.id, fileIds));
    });
};

/** I file eliminati prima di `before`: le loro righe (e copie sul NAS) si possono togliere. */
export const listFilesDeletedBefore = (before: Date) =>
    db
        .select({ id: customerFileTable.id, nasCopiedAt: customerFileTable.nasCopiedAt })
        .from(customerFileTable)
        .where(and(isNotNull(customerFileTable.deletedAt), lt(customerFileTable.deletedAt, before)))
        .orderBy(asc(customerFileTable.id));

/** Solo righe già eliminate: un file attivo non si toglie mai da qui. */
export const purgeDeletedFileRows = async (fileIds: number[]) => {
    if (fileIds.length === 0) {
        return;
    }

    await db
        .delete(customerFileTable)
        .where(and(inArray(customerFileTable.id, fileIds), isNotNull(customerFileTable.deletedAt)));
};

/** Gli id, fra quelli dati, che hanno ancora una riga (attiva o eliminata). */
export const existingFileIds = async (fileIds: number[]) => {
    if (fileIds.length === 0) {
        return new Set<number>();
    }

    const rows = await db
        .select({ id: customerFileTable.id })
        .from(customerFileTable)
        .where(inArray(customerFileTable.id, fileIds));

    return new Set(rows.map((row) => row.id));
};

/**
 * L'ultimo id dato dalla sequenza dei file, non il massimo delle righe: togliere le righe con l'id
 * più alto (pulizia, cliente eliminato) abbassa il massimo, la sequenza no. Torna indietro solo
 * con il ripristino di un backup più vecchio (pg_dump salva anche la sequenza): proprio il caso in
 * cui le copie con id più alti appartengono a file caricati dopo, da non toccare.
 */
export const getLastIssuedFileId = async (executor: Executor = db) => {
    const result = await executor.execute<{ value: string | number | null }>(
        sql`select case when is_called then last_value else 0 end as value from customer_file_id_seq`
    );
    return Number(result.rows[0]?.value ?? 0);
};

/** L'id più alto fra le righe, anche eliminate; 0 senza righe. */
export const getMaxFileId = async (executor: Executor = db) => {
    const [row] = await executor
        .select({ id: sql<number>`coalesce(max(${customerFileTable.id}), 0)`.mapWith(Number) })
        .from(customerFileTable);

    return row?.id ?? 0;
};

/** Tutti i file attivi, per il recupero dal NAS dei contenuti che mancano sul disco. */
export const listActiveFilesForRecovery = () =>
    db
        .select({
            id: customerFileTable.id,
            sizeBytes: customerFileTable.sizeBytes,
            nasCopiedAt: customerFileTable.nasCopiedAt,
        })
        .from(customerFileTable)
        .where(activeFile)
        .orderBy(asc(customerFileTable.id));

/** I numeri del riquadro nel pannello Backup. */
export const getNasCopyCounts = async () => {
    const [row] = await db
        .select({
            active: sql<number>`count(*) filter (where ${customerFileTable.deletedAt} is null)`.mapWith(Number),
            copied: sql<number>`count(*) filter (where ${customerFileTable.deletedAt} is null and ${customerFileTable.nasCopiedAt} is not null)`.mapWith(
                Number
            ),
            activeBytes:
                sql<number>`coalesce(sum(${customerFileTable.sizeBytes}) filter (where ${customerFileTable.deletedAt} is null), 0)`.mapWith(
                    Number
                ),
            pendingBytes:
                sql<number>`coalesce(sum(${customerFileTable.sizeBytes}) filter (where ${customerFileTable.deletedAt} is null and ${customerFileTable.nasCopiedAt} is null), 0)`.mapWith(
                    Number
                ),
        })
        .from(customerFileTable);

    return {
        active: row?.active ?? 0,
        copied: row?.copied ?? 0,
        pending: (row?.active ?? 0) - (row?.copied ?? 0),
        activeBytes: row?.activeBytes ?? 0,
        pendingBytes: row?.pendingBytes ?? 0,
    };
};

/**
 * La ricerca globale per nome di file, in tutti i clienti: i più recenti prima. Un file si trova
 * per un pezzo del nome, senza maiuscole né accenti, sull'indice trigram della migration 0074.
 * Con il cliente e la cartella, perché il risultato porta dritto alla cartella giusta.
 */
export const searchActiveFiles = async (search: string, limit: number) =>
    db
        .select({
            id: customerFileTable.id,
            fileName: customerFileTable.fileName,
            customerId: customerFileTable.customerId,
            customerName: customerName(),
            folderId: customerFileTable.folderId,
            folderName: customerFolderTable.name,
            uploadedAt: customerFileTable.uploadedAt,
        })
        .from(customerFileTable)
        .innerJoin(customerTable, eq(customerTable.id, customerFileTable.customerId))
        .leftJoin(
            customerFolderTable,
            and(
                eq(customerFolderTable.id, customerFileTable.folderId),
                eq(customerFolderTable.customerId, customerFileTable.customerId)
            )
        )
        .where(and(activeFile, containsTextAccentInsensitive(customerFileTable.fileName, `%${search}%`)))
        .orderBy(sql`${customerFileTable.uploadedAt} DESC`, sql`${customerFileTable.id} DESC`)
        .limit(limit);
