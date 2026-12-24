import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline, type PassThrough } from "node:stream";
import express, { Router, type Request, type Response } from "express";
import multer from "multer";
import yazl from "yazl";
import { z } from "zod";
import { db } from "../db";
import {
    countActiveFiles,
    createFolder,
    deleteFolder,
    ensureFolderPath,
    fileNotFoundMessage,
    findActiveFileByName,
    findUploadConflicts,
    folderNotFoundMessage,
    getCustomerLabel,
    getFile,
    getFolder,
    getFolderPath,
    insertFile,
    listActiveFilesForZip,
    listAllFolders,
    listFolderContents,
    nextFreeFileName,
    softDeleteFile,
    updateFile,
    updateFolder,
} from "../db/queries/customerFile";
import { customerFileMaxBytes } from "../db/schema";
import { auditAs, describeSubject, setAuditSubject } from "../middleware/auditContext";
import { ApiError } from "../services/apiError";
import { isNasEnabled } from "../services/backupManager";
import {
    customerFilePath,
    customerFilesUploadDir,
    moveUploadIntoPlace,
    readCustomerFile,
    removeCustomerFiles,
    statCustomerFile,
    writeCustomerFile,
} from "../services/customerFiles";
import { planCustomerFilesZip } from "../services/customerFilesZip";
import { cleanNameSegment, cleanUploadedFileName } from "../services/uploadedFileName";
import { validate, validatedParams, validatedQuery } from "./validation";
import { idSchema, strictIdSchema } from "./fieldSchemas";

/**
 * File e cartelle di un cliente (carta Trello 102), montata su `/api/customers/:customerId/files`.
 * Ogni rotta controlla che cartella e file siano di quel cliente: un id di un altro cliente
 * risponde 404 come uno inesistente.
 */
const customerFilesRouter = Router({ mergeParams: true });

/** I file di testo che l'app sa aprire e modificare: oltre, si scaricano. */
const editableExtensions = [".txt", ".md"];
export const editableTextMaxBytes = 1024 * 1024;
const maxFilesPerUpload = 200;
const maxFolderDepth = 30;

const isEditable = (fileName: string) => editableExtensions.includes(path.extname(fileName).toLowerCase());

const upload = multer({
    storage: multer.diskStorage({
        destination: (_req, _file, callback) => {
            fs.promises.mkdir(customerFilesUploadDir(), { recursive: true }).then(
                () => callback(null, customerFilesUploadDir()),
                (error: Error) => callback(error, "")
            );
        },
        filename: (_req, _file, callback) => callback(null, crypto.randomUUID()),
    }),
    limits: { fileSize: customerFileMaxBytes, files: maxFilesPerUpload, fields: 10, fieldSize: 1024 * 1024 },
});

const nameSchema = z
    .string()
    .max(255)
    .refine((value) => !/[\\/]/.test(value), { message: "Il nome non può contenere / o \\" })
    .transform((value, context) => {
        const cleaned = cleanNameSegment(value);

        if (!cleaned) {
            context.addIssue({ code: "custom", message: "Il nome non è valido" });
            return z.NEVER;
        }

        return cleaned;
    });

const optionalFolderId = idSchema.nullable().optional();
const customerParamsSchema = z.object({ customerId: idSchema });
const folderQuerySchema = z.object({ folderId: optionalFolderId });
const folderParamsSchema = customerParamsSchema.extend({ folderId: idSchema });
const fileParamsSchema = customerParamsSchema.extend({ fileId: idSchema });

/**
 * Un percorso relativo di un file caricato con la sua cartella ("Foto/2024/a.jpg"), in segmenti.
 * Null se contiene "." o ".." o un nome vuoto dopo la pulizia: non si esce mai dalla cartella scelta.
 */
export const parseRelativePath = (relativePath: string): string[] | null => {
    const parts = relativePath.split(/[\\/]+/).filter((part) => part !== "");

    if (parts.length === 0 || parts.length > maxFolderDepth) {
        return null;
    }

    const cleaned = parts.map((part) => cleanNameSegment(part));

    return cleaned.every((part): part is string => part !== null) &&
        parts.every((part) => part !== "." && part !== "..")
        ? cleaned
        : null;
};

/** Il cliente esiste? Il suo nome serve al registro attività. */
const requireCustomer = async (req: Request) => {
    const label = await getCustomerLabel(validatedParams<typeof customerParamsSchema>(req).customerId);

    if (label === null) {
        throw new ApiError("Cliente non trovato", 404);
    }

    return label;
};

const requireFolder = async (customerId: number, folderId: number | null | undefined) => {
    if (folderId == null) {
        return null;
    }

    if (!(await getFolder(customerId, folderId))) {
        throw new ApiError(folderNotFoundMessage, 404);
    }

    return folderId;
};

const subject = (req: Request, customerLabel: string, what: string) =>
    describeSubject(validatedParams<typeof customerParamsSchema>(req).customerId, customerLabel, "·", what);

customerFilesRouter.get("/", validate({ params: customerParamsSchema, query: folderQuerySchema }), async (req, res) => {
    await requireCustomer(req);
    const { customerId } = validatedParams<typeof customerParamsSchema>(req);
    const folderId = await requireFolder(customerId, validatedQuery<typeof folderQuerySchema>(req).folderId);
    const contents = await listFolderContents(customerId, folderId);
    const filePath = folderId === null ? [] : await getFolderPath(customerId, folderId);
    // Un file senza byte su disco (ripristino di un backup più vecchio dei file): si mostra
    // come "non disponibile" invece di rispondere errore allo scaricamento.
    const files = await Promise.all(
        contents.files.map(async (file) => ({ ...file, missing: (await statCustomerFile(file.id)) === null }))
    );

    // `nasBackup`: senza copia sul NAS i file stanno solo sul disco del server, e il tab lo dice.
    res.json({ path: filePath, folders: contents.folders, files, nasBackup: await isNasEnabled() });
});

customerFilesRouter.get("/folders", validate({ params: customerParamsSchema }), async (req, res) => {
    await requireCustomer(req);
    res.json(await listAllFolders(validatedParams<typeof customerParamsSchema>(req).customerId));
});

customerFilesRouter.get("/count", validate({ params: customerParamsSchema }), async (req, res) => {
    res.json({ count: await countActiveFiles(validatedParams<typeof customerParamsSchema>(req).customerId) });
});

customerFilesRouter.post(
    "/folders",
    auditAs("creata cartella del cliente"),
    validate({
        params: customerParamsSchema,
        body: z.object({ name: nameSchema, parentId: optionalFolderId }).strict(),
    }),
    async (req, res) => {
        const customerLabel = await requireCustomer(req);
        const { customerId } = validatedParams<typeof customerParamsSchema>(req);
        const body = req.body as { name: string; parentId?: number | null };
        const parentId = await requireFolder(customerId, body.parentId);
        const folder = await createFolder(customerId, parentId, body.name);

        setAuditSubject(res, subject(req, customerLabel, folder.name));
        res.status(201).json(folder);
    }
);

customerFilesRouter.patch(
    "/folders/:folderId",
    auditAs("modificata cartella del cliente"),
    validate({
        params: folderParamsSchema,
        body: z
            .object({ name: nameSchema.optional(), parentId: optionalFolderId })
            .strict()
            .refine((value) => Object.keys(value).length > 0, { message: "Nessuna modifica indicata" }),
    }),
    async (req, res) => {
        const customerLabel = await requireCustomer(req);
        const { customerId, folderId } = validatedParams<typeof folderParamsSchema>(req);
        const changes = req.body as { name?: string; parentId?: number | null };

        if (changes.parentId !== undefined) {
            await requireFolder(customerId, changes.parentId);
        }

        const folder = await updateFolder(customerId, folderId, changes);

        if (!folder) {
            throw new ApiError(folderNotFoundMessage, 404);
        }

        setAuditSubject(res, subject(req, customerLabel, folder.name));
        res.json(folder);
    }
);

customerFilesRouter.delete(
    "/folders/:folderId",
    auditAs("eliminata cartella del cliente"),
    validate({ params: folderParamsSchema }),
    async (req, res) => {
        const customerLabel = await requireCustomer(req);
        const { customerId, folderId } = validatedParams<typeof folderParamsSchema>(req);
        const deleted = await deleteFolder(customerId, folderId);

        if (!deleted) {
            throw new ApiError(folderNotFoundMessage, 404);
        }

        await removeCustomerFiles(deleted.fileIds);
        setAuditSubject(res, subject(req, customerLabel, `${deleted.folder.name} (${deleted.fileIds.length} file)`));
        res.json({ message: "Cartella eliminata", deletedFiles: deleted.fileIds.length });
    }
);

customerFilesRouter.post(
    "/conflicts",
    validate({
        params: customerParamsSchema,
        body: z.object({ folderId: optionalFolderId, paths: z.array(z.string().max(4096)).max(5000) }).strict(),
    }),
    async (req, res) => {
        await requireCustomer(req);
        const { customerId } = validatedParams<typeof customerParamsSchema>(req);
        const body = req.body as { folderId?: number | null; paths: string[] };
        const folderId = await requireFolder(customerId, body.folderId);
        const parsed = body.paths.map(parseRelativePath);

        if (parsed.some((segments) => segments === null)) {
            throw new ApiError("Uno dei percorsi non è valido", 400);
        }

        res.json({ conflicts: await findUploadConflicts(customerId, folderId, parsed as string[][]) });
    }
);

const uploadBodySchema = z.object({
    folderId: z.preprocess((value) => (value === "" || value === "null" ? null : value), optionalFolderId),
    // I percorsi relativi, nello stesso ordine dei file, come JSON: il nome che arriva da multer
    // perde le cartelle, e in UTF-8 qui non serve la riconversione da latin1.
    paths: z
        .string()
        .optional()
        .transform((value, context) => {
            if (value === undefined) {
                return undefined;
            }

            try {
                const parsed: unknown = JSON.parse(value);

                if (Array.isArray(parsed) && parsed.every((item) => typeof item === "string")) {
                    return parsed as string[];
                }
            } catch {
                // sotto
            }

            context.addIssue({ code: "custom", message: "Percorsi dei file non validi" });
            return z.NEVER;
        }),
    // Cosa fare con un nome già presente: il frontend lo chiede prima (`/conflicts`).
    conflict: z.enum(["fail", "replace", "rename"]).default("fail"),
});

customerFilesRouter.post(
    "/",
    auditAs("caricato file del cliente"),
    validate({ params: customerParamsSchema }),
    upload.array("files", maxFilesPerUpload),
    async (req, res) => {
        const uploaded = (req.files as Express.Multer.File[] | undefined) ?? [];

        try {
            const customerLabel = await requireCustomer(req);
            const { customerId } = validatedParams<typeof customerParamsSchema>(req);
            const parsedBody = uploadBodySchema.safeParse(req.body);

            if (!parsedBody.success) {
                throw new ApiError(parsedBody.error.issues[0]?.message ?? "Dati non validi", 400);
            }

            const { paths, conflict } = parsedBody.data;
            const folderId = await requireFolder(customerId, parsedBody.data.folderId);

            if (uploaded.length === 0) {
                throw new ApiError("Nessun file caricato", 400);
            }

            if (paths && paths.length !== uploaded.length) {
                throw new ApiError("Percorsi dei file non validi", 400);
            }

            const segmentsOf = uploaded.map((file, index) =>
                paths ? parseRelativePath(paths[index]) : [cleanUploadedFileName(file.originalname, "file")]
            );

            if (segmentsOf.some((segments) => segments === null)) {
                throw new ApiError("Uno dei percorsi non è valido", 400);
            }

            const saved = [];

            // Un file per transazione: se il decimo fallisce, i primi nove restano caricati e il
            // messaggio dice quale non è entrato.
            for (const [index, file] of uploaded.entries()) {
                const segments = segmentsOf[index]!;
                const requestedName = segments.at(-1)!;
                const replacedIds: number[] = [];

                const row = await db.transaction(async (tx) => {
                    const targetFolder = await ensureFolderPath(tx, customerId, folderId, segments.slice(0, -1));
                    let fileName = requestedName;
                    const existing = await findActiveFileByName(tx, customerId, targetFolder, requestedName);

                    if (existing && conflict === "replace") {
                        await softDeleteFile(customerId, existing.id, tx);
                        replacedIds.push(existing.id);
                    } else if (existing && conflict === "rename") {
                        fileName = await nextFreeFileName(tx, customerId, targetFolder, requestedName);
                    } else if (existing) {
                        throw new ApiError(`«${requestedName}» c'è già in questa cartella`, 409);
                    }

                    const inserted = await insertFile(tx, {
                        customerId,
                        folderId: targetFolder,
                        fileName,
                        sizeBytes: file.size,
                        contentType: file.mimetype ? file.mimetype.slice(0, 255) : null,
                        uploadedBy: req.user?.id ?? null,
                    });

                    // Dentro la transazione: se il rename fallisce la riga non resta senza file.
                    await moveUploadIntoPlace(file.path, inserted.id);
                    return inserted;
                });

                await removeCustomerFiles(replacedIds);
                saved.push(row);
            }

            setAuditSubject(
                res,
                subject(req, customerLabel, saved.length === 1 ? saved[0].fileName : `${saved.length} file`)
            );
            res.status(201).json({ files: saved });
        } finally {
            // Quelli già spostati non ci sono più; restano solo quelli non entrati.
            await Promise.all(uploaded.map((file) => fs.promises.rm(file.path, { force: true })));
        }
    }
);

const newFileKinds = {
    text: { extension: ".txt", template: null, contentType: "text/plain" },
    markdown: { extension: ".md", template: null, contentType: "text/markdown" },
    word: {
        extension: ".docx",
        template: "vuoto.docx",
        contentType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    },
    excel: {
        extension: ".xlsx",
        template: "vuoto.xlsx",
        contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    },
} as const;

const templatePath = (name: string) => path.join(process.cwd(), "public", "file-templates", name);

/** "Verbale" → "Verbale.docx"; un'estensione già giusta non si ripete. */
const withExtension = (name: string, extension: string) =>
    name.toLowerCase().endsWith(extension) ? name : `${name.slice(0, 255 - extension.length)}${extension}`;

customerFilesRouter.post(
    "/new",
    auditAs("creato file del cliente"),
    validate({
        params: customerParamsSchema,
        body: z
            .object({
                kind: z.enum(Object.keys(newFileKinds) as [keyof typeof newFileKinds]),
                name: nameSchema,
                folderId: optionalFolderId,
            })
            .strict(),
    }),
    async (req, res) => {
        const customerLabel = await requireCustomer(req);
        const { customerId } = validatedParams<typeof customerParamsSchema>(req);
        const body = req.body as { kind: keyof typeof newFileKinds; name: string; folderId?: number | null };
        const folderId = await requireFolder(customerId, body.folderId);
        const kind = newFileKinds[body.kind];
        const content = kind.template ? await fs.promises.readFile(templatePath(kind.template)) : Buffer.alloc(0);
        const fileName = withExtension(body.name, kind.extension);

        const row = await db.transaction(async (tx) => {
            const inserted = await insertFile(tx, {
                customerId,
                folderId,
                fileName,
                sizeBytes: content.length,
                contentType: kind.contentType,
                uploadedBy: req.user?.id ?? null,
            });

            await writeCustomerFile(inserted.id, content);
            return inserted;
        });

        setAuditSubject(res, subject(req, customerLabel, row.fileName));
        res.status(201).json(row);
    }
);

const requireFile = async (req: Request) => {
    const { customerId, fileId } = validatedParams<typeof fileParamsSchema>(req);
    const file = await getFile(customerId, fileId);

    if (!file) {
        throw new ApiError(fileNotFoundMessage, 404);
    }

    return file;
};

const missingFileMessage =
    "Il file non è disponibile sul server (per esempio dopo il ripristino di un backup): va recuperato dal NAS.";

/** Uno scaricamento interrotto dal client è normale: nel log solo i guasti del server. */
const logInterruptedSend = (what: string, error: NodeJS.ErrnoException | null | undefined) => {
    if (error && error.code !== "ERR_STREAM_PREMATURE_CLOSE") {
        console.error(`${what} interrotto: ${error.message}`);
    }
};

/** "1,2,3" → [1, 2, 3]; vuoto → []. Al massimo 1000 id per tipo, come tetto a una richiesta. */
const idListSchema = z
    .string()
    .optional()
    .transform((value) => (value ? value.split(",") : []))
    .pipe(z.array(z.string().regex(/^\d+$/).transform(Number).pipe(strictIdSchema)).max(1000));

const zipQuerySchema = z
    .object({ files: idListSchema, folders: idListSchema })
    .refine((query) => query.files.length + query.folders.length > 0, { message: "Niente da scaricare" });

/**
 * Uno ZIP dei file e delle cartelle scelti (con tutto il contenuto delle cartelle). Si crea in
 * streaming, senza compressione: foto, PDF e documenti sono già compressi, e ricomprimerli costava
 * solo CPU del server. I file che mancano sul disco finiscono elencati in "File mancanti.txt".
 */
customerFilesRouter.get(
    "/zip",
    validate({ params: customerParamsSchema, query: zipQuerySchema }),
    async (req, res: Response) => {
        const customerLabel = await requireCustomer(req);
        const { customerId } = validatedParams<typeof customerParamsSchema>(req);
        const { files: fileIds, folders: folderIds } = validatedQuery<typeof zipQuerySchema>(req);
        const [folders, files] = await Promise.all([listAllFolders(customerId), listActiveFilesForZip(customerId)]);
        const plan = planCustomerFilesZip(folders, files, fileIds, folderIds);

        if (plan.files.length === 0 && plan.emptyFolders.length === 0) {
            throw new ApiError(fileNotFoundMessage, 404);
        }

        const sizes = await Promise.all(plan.files.map((entry) => statCustomerFile(entry.fileId)));
        const present = plan.files.filter((_, index) => sizes[index] !== null);
        const missing = plan.files.filter((_, index) => sizes[index] === null);
        const onlyFolder =
            fileIds.length === 0 && folderIds.length === 1
                ? folders.find((folder) => folder.id === folderIds[0])
                : undefined;

        setAuditSubject(res, subject(req, customerLabel, onlyFolder?.name ?? `${plan.files.length} file`));

        // Il client se n'è già andato durante le letture qui sopra.
        if (res.destroyed) {
            return;
        }

        const zip = new yazl.ZipFile();
        let current: fs.ReadStream | undefined;

        // Prima delle voci: la prima si apre già dentro `addReadStreamLazy`.
        zip.on("error", (error: Error) => (zip.outputStream as PassThrough).destroy(error));

        for (const entry of present) {
            zip.addReadStreamLazy(entry.path, { compress: false }, (callback) => {
                // Senza richiamare `callback` lo ZIP si ferma qui: non si aprono altri file.
                if (res.destroyed) {
                    return;
                }

                current = fs.createReadStream(customerFilePath(entry.fileId));
                // yazl non ascolta gli errori dello stream (un file eliminato nel frattempo).
                current.on("error", (error) => zip.emit("error", error));
                callback(null, current);
            });
        }

        for (const folderPath of plan.emptyFolders) {
            zip.addEmptyDirectory(folderPath);
        }

        if (missing.length > 0) {
            zip.addBuffer(
                Buffer.from(
                    `Questi file non sono disponibili sul server e vanno recuperati dal NAS (Impostazioni → Backup):\r\n\r\n${missing
                        .map((entry) => entry.path)
                        .join("\r\n")}\r\n`,
                    "utf8"
                ),
                "File mancanti.txt",
                { compress: false }
            );
        }

        zip.end();
        res.attachment(`${onlyFolder?.name ?? `File di ${customerLabel}`}.zip`);
        res.setHeader("Content-Type", "application/zip");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Cache-Control", "private, no-store, no-transform");
        pipeline(zip.outputStream, res, (error) => {
            // `pipeline` non vede i pipe interni di yazl: il file aperto si chiude qui.
            current?.destroy();
            logInterruptedSend("ZIP dei file", error);
        });
    }
);

customerFilesRouter.get("/:fileId/download", validate({ params: fileParamsSchema }), async (req, res: Response) => {
    const file = await requireFile(req);
    setAuditSubject(res, subject(req, await requireCustomer(req), file.fileName));
    const size = await statCustomerFile(file.id);

    if (size === null) {
        throw new ApiError(missingFileMessage, 404);
    }

    // Sempre come allegato e come byte generici: un HTML o un SVG caricato non deve mai essere
    // interpretato dal browser dentro l'app.
    res.attachment(file.fileName);
    res.setHeader("Content-Type", "application/octet-stream");
    // Anche nginx lo aggiunge (`security-headers.conf`); qui vale pure senza il proxy.
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Length", String(size));
    // `no-transform`: senza, `compression()` passava in brotli anche 90 MB di foto e archivi già
    // compressi — CPU del server per niente — e toglieva la `Content-Length`, quindi il browser non
    // sapeva quanto mancava.
    res.setHeader("Cache-Control", "private, no-store, no-transform");

    if (res.destroyed) {
        return;
    }

    pipeline(fs.createReadStream(customerFilePath(file.id)), res, (error) =>
        logInterruptedSend("Scaricamento di un file", error)
    );
});

customerFilesRouter.get("/:fileId/content", validate({ params: fileParamsSchema }), async (req, res) => {
    const file = await requireFile(req);
    setAuditSubject(res, subject(req, await requireCustomer(req), file.fileName));

    if (!isEditable(file.fileName)) {
        throw new ApiError("Solo i file di testo (.txt, .md) si aprono nell'app", 400);
    }

    const size = await statCustomerFile(file.id);

    if (size === null) {
        throw new ApiError(missingFileMessage, 404);
    }

    if (size > editableTextMaxBytes) {
        throw new ApiError("Il file è troppo grande per aprirlo nell'app: scaricalo", 400);
    }

    res.json({ file, content: (await readCustomerFile(file.id)).toString("utf8") });
});

/**
 * Salva il testo modificato. Come «Sostituisci»: un file nuovo (id nuovo) prende il posto del
 * vecchio, che viene eliminato; così un id non cambia mai contenuto e la copia sul NAS resta giusta.
 */
customerFilesRouter.put(
    "/:fileId/content",
    auditAs("modificato file del cliente"),
    validate({ params: fileParamsSchema }),
    express.text({ type: "text/plain", limit: editableTextMaxBytes }),
    async (req, res) => {
        const customerLabel = await requireCustomer(req);
        const { customerId, fileId } = validatedParams<typeof fileParamsSchema>(req);

        if (typeof req.body !== "string") {
            throw new ApiError("Il contenuto deve essere testo", 400);
        }

        const content = Buffer.from(req.body, "utf8");

        const row = await db.transaction(async (tx) => {
            const old = await getFile(customerId, fileId, tx);

            if (!old) {
                throw new ApiError(fileNotFoundMessage, 404);
            }

            if (!isEditable(old.fileName)) {
                throw new ApiError("Solo i file di testo (.txt, .md) si modificano nell'app", 400);
            }

            await softDeleteFile(customerId, old.id, tx);
            const inserted = await insertFile(tx, {
                customerId,
                folderId: old.folderId,
                fileName: old.fileName,
                sizeBytes: content.length,
                contentType: old.contentType,
                uploadedBy: req.user?.id ?? null,
            });

            await writeCustomerFile(inserted.id, content);
            return inserted;
        });

        await removeCustomerFiles([fileId]);
        setAuditSubject(res, subject(req, customerLabel, row.fileName));
        res.json(row);
    }
);

customerFilesRouter.patch(
    "/:fileId",
    auditAs("modificato file del cliente"),
    validate({
        params: fileParamsSchema,
        body: z
            .object({ fileName: nameSchema.optional(), folderId: optionalFolderId })
            .strict()
            .refine((value) => Object.keys(value).length > 0, { message: "Nessuna modifica indicata" }),
    }),
    async (req, res) => {
        const customerLabel = await requireCustomer(req);
        const { customerId, fileId } = validatedParams<typeof fileParamsSchema>(req);
        const changes = req.body as { fileName?: string; folderId?: number | null };

        if (changes.folderId !== undefined) {
            await requireFolder(customerId, changes.folderId);
        }

        const file = await updateFile(customerId, fileId, changes);

        if (!file) {
            throw new ApiError(fileNotFoundMessage, 404);
        }

        setAuditSubject(res, subject(req, customerLabel, file.fileName));
        res.json(file);
    }
);

customerFilesRouter.delete(
    "/:fileId",
    auditAs("eliminato file del cliente"),
    validate({ params: fileParamsSchema }),
    async (req, res) => {
        const customerLabel = await requireCustomer(req);
        const { customerId, fileId } = validatedParams<typeof fileParamsSchema>(req);
        const file = await softDeleteFile(customerId, fileId);

        if (!file) {
            throw new ApiError(fileNotFoundMessage, 404);
        }

        await removeCustomerFiles([file.id]);
        setAuditSubject(res, subject(req, customerLabel, file.fileName));
        res.json({ message: "File eliminato" });
    }
);

export default customerFilesRouter;
