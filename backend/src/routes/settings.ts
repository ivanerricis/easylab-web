import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { idParamsSchema, sendListResponse } from "./crudRouter";
import { isValidPhoneNumber, PHONE_INVALID_MESSAGE } from "./phone";
import { getIdParam, validate, validatedParams, validatedQuery } from "./validation";
import { requireAdmin } from "../middleware/requireAuth";
import { getAlertRecipient } from "../services/alertEmail";
import { assertOwnPassword } from "../services/authManager";
import { consumeEmailSendSlot } from "../services/emailSendRateLimit";
import { getJobsOverview } from "../services/jobsOverview";
import {
    exportBackupKey,
    getBackupDumpPath,
    getBackupSettings,
    listBackupDumps,
    refreshBackupSchedule,
    restoreBackupFromExisting,
    restoreBackupFromUpload,
    testSmbConnection,
    updateBackupSettings,
} from "../services/backupManager";
import { getEmailLogById, listEmailLog } from "../db/queries/emailLog";
import { maxPageSize } from "../db/queries/pagination";
import { getRestoreTestRun, startRestoreTest } from "../services/backupRestoreTest";
import { getBackupRun, startBackupRun } from "../services/backupRun";
import {
    getCustomerFilesNasStatus,
    startCustomerFilesNasSync,
    startCustomerFilesRecovery,
} from "../services/customerFilesNas";
import { smbPathPattern, smbPathRequirementsMessage } from "../services/backupSmb";
import { canonicalTimeZone, getCompanySettings, updateCompanySettings } from "../services/companyManager";
import { getEmailSettings, sendEmail, testEmailConnection, updateEmailSettings } from "../services/emailManager";
import { dismissSetupChecklist, getSetupChecklist, markCompanySaved } from "../services/setupChecklist";
import { getLogoStatus, resetLogo, saveLogo } from "../services/logoManager";
import {
    getLogFilePath,
    getLogRetentionDays,
    listLogFiles,
    listRecentFailedLogins,
    readLogEntries,
    setLogRetentionDays,
} from "../services/logManager";
import { getPurchaseHistoryDays, setPurchaseHistoryDays } from "../services/purchaseRetention";
import { getStatusColors, setStatusColors, statusColorKeys, statusColorNames } from "../services/statusColors";
import { getSystemStatus } from "../services/systemStatus";
import { getUpdateStatus, requestUpdateCheck } from "../services/updateManager";
import {
    cancelScheduledUpdate,
    getScheduledAt,
    getUpdateSchedule,
    runUpdateNow,
    scheduleUpdate,
} from "../services/updateSchedule";
import { auditAs, setAuditSubject } from "../middleware/auditContext";
import { daySchema } from "./fieldSchemas";

// Le rotte qui sotto non hanno try/catch: i servizi sollevano `ApiError` (messaggio e
// status già decisi da chi sa cosa è andato storto) ed Express 5 inoltra da solo il
// rifiuto di un handler async a `middleware/errorHandler.ts`, che lo traduce in risposta.
// Prima ogni famiglia di impostazioni aveva la propria classe d'errore identica alle
// altre e la propria copia del codice di traduzione, ripetuta in ogni rotta.

const settingsRouter = Router();

// La cartella remota finisce nella stringa di comandi di smbclient: senza una whitelist
// lascia scegliere al chiamante quali comandi smbclient esegue, e fra questi ci sono `get`
// e `put`, che leggono e scrivono file del container (vedi services/backupSmb.ts). Validarla
// già qui dà all'utente un 400 con un messaggio comprensibile invece di un errore
// generico sollevato più a valle.
const smbPathSchema = z.string().trim().max(512).regex(smbPathPattern, smbPathRequirementsMessage);
const logoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
// Il dump viene tenuto in memoria per intero, quindi senza un tetto una sola richiesta
// basta a esaurire la RAM del container. 512 MB sono molto sopra i dump reali del
// laboratorio e sotto il limite di 100 MB per richiesta del piano Cloudflare, che nella
// pratica taglia prima: un archivio più grande va ripristinato dalla VM con
// scripts/restore-db.sh, come già documentato per lo stesso motivo in nginx.conf.
const maxDumpUploadBytes = 512 * 1024 * 1024;
const dumpUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxDumpUploadBytes } });

const backupSettingsSchema = z
    .object({
        autoEnabled: z.boolean(),
        scheduleMode: z.enum(["days", "hours"]),
        frequencyDays: z.coerce.number().int().min(1).max(365),
        runAt: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
        weekdays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
        intervalHours: z.coerce.number().int().min(1).max(12),
        windowStart: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
        windowEnd: z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/),
        maxBackupsToKeep: z.coerce.number().int().min(1).max(365),
        notifyEmailOnFailure: z.boolean(),
        smbEnabled: z.boolean(),
        smbHost: z.string().trim().max(255),
        smbShare: z.string().trim().max(255),
        smbPath: smbPathSchema,
        smbDomain: z.string().trim().max(255),
        smbPort: z.coerce.number().int().min(1).max(65535),
        smbUsername: z.string().trim().max(255),
        smbPassword: z.string().max(512).optional(),
    })
    .strict();

const backupKeySchema = z.string().trim().length(64);

// La password dell'admin, chiesta di nuovo come per le altre operazioni che non si annullano:
// una sessione rubata, o una pagina di un sottodominio vicino che la usa, non deve bastare a
// sostituire il database.
const restorePasswordSchema = z.string().min(1).max(512);

const backupRestoreSchema = z
    .object({
        fileName: z.string().trim().min(1).max(255),
        resetSchema: z.boolean(),
        password: restorePasswordSchema,
        // Serve solo quando l'archivio è cifrato con una chiave diversa da quella di questo
        // server (tipicamente: ripristino su una macchina nuova). Vedi services/backupKey.ts.
        backupKey: backupKeySchema.optional(),
        // La conferma per un archivio non cifrato: vedi `performRestore`.
        allowUnencrypted: z.boolean().optional(),
    })
    .strict();

const backupTestSchema = z.object({ fileName: z.string().trim().min(1).max(255) }).strict();

const backupKeyExportSchema = z
    .object({
        password: restorePasswordSchema,
    })
    .strict();

const smbTestSchema = z
    .object({
        host: z.string().trim().min(1).max(255),
        share: z.string().trim().min(1).max(255),
        path: smbPathSchema,
        domain: z.string().trim().max(255),
        port: z.coerce.number().int().min(1).max(65535),
        username: z.string().trim().min(1).max(255),
        password: z.string().min(1).max(512),
    })
    .strict();

const companySettingsSchema = z
    .object({
        name: z.string().trim().min(1).max(255),
        // Vuota va bene; se c'è deve essere valida: ci arrivano gli avvisi (`alertEmail.ts`).
        email: z
            .string()
            .trim()
            .max(255)
            .refine((value) => value === "" || z.string().email().safeParse(value).success, {
                message: "L'email dell'azienda non è valida",
            }),
        address: z.string().trim().max(512),
        // Facoltativo (può restare vuoto), ma se è compilato vale la regola dei telefoni.
        phone: z
            .string()
            .trim()
            .max(50)
            .refine((value) => value === "" || isValidPhoneNumber(value), { message: PHONE_INVALID_MESSAGE }),
        // Facoltativo: chi non lo manda tiene il fuso salvato. Il nome si verifica qui con lo
        // stesso criterio del servizio, così un fuso inventato risponde 400 con un messaggio chiaro.
        timeZone: z
            .string()
            .trim()
            .max(64)
            .refine((value) => canonicalTimeZone(value) !== null, { message: "Fuso orario non riconosciuto" })
            .optional(),
    })
    .strict();

const emailSettingsSchema = z
    .object({
        enabled: z.boolean(),
        host: z.string().trim().max(255),
        port: z.coerce.number().int().min(1).max(65535),
        secure: z.boolean(),
        username: z.string().trim().max(255),
        password: z.string().max(512).optional(),
        fromName: z.string().trim().max(255),
        // Stringa vuota ammessa (impostazioni non ancora compilate); se non vuota deve essere
        // un'email valida secondo .email() di zod, la stessa regola usata da "Invia prova"
        // (emailTestSchema qui sotto) e da routes/customers.ts: prima una regex permissiva qui
        // e .email() là potevano dare esiti diversi sullo stesso indirizzo.
        fromEmail: z
            .string()
            .trim()
            .max(255)
            .refine((value) => value === "" || z.string().email().safeParse(value).success, {
                message: "L'email mittente non è valida",
            }),
        alertEmail: z
            .string()
            .trim()
            .max(255)
            .refine((value) => value === "" || z.string().email().safeParse(value).success, {
                message: "L'email per gli avvisi non è valida",
            })
            // Facoltativa: una scheda aperta prima dell'aggiornamento non la manda (vedi emailManager).
            .optional(),
    })
    .strict();

const emailTestSchema = z
    .object({
        host: z.string().trim().min(1).max(255),
        port: z.coerce.number().int().min(1).max(65535),
        secure: z.boolean(),
        username: z.string().trim().min(1).max(255),
        // Assente o vuota: il server usa la password salvata, che il browser non riceve mai.
        password: z.string().max(512).optional(),
        fromName: z.string().trim().max(255),
        fromEmail: z.string().trim().min(1).email().max(255),
    })
    .strict();

const logDayKeyParamsSchema = z
    .object({
        dayKey: daySchema(),
    })
    .strict();

const logEntriesQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).optional(),
        pageSize: z.coerce.number().int().min(1).max(maxPageSize).optional(),
        search: z.string().trim().max(255).optional(),
    })
    .strict();

const logRetentionSchema = z.object({ maxDays: z.coerce.number().int().min(1).max(90) }).strict();

const purchaseRetentionSchema = z.object({ historyDays: z.coerce.number().int().min(1).max(365) }).strict();

// Solo chiavi e colori noti: `.strict()` rifiuta una chiave sconosciuta, l'enum un colore fuori tavolozza.
const statusColorsSchema = z
    .object(Object.fromEntries(statusColorKeys.map((key) => [key, z.enum(statusColorNames).optional()])))
    .strict();

const failedLoginsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional() }).strict();

// Le uniche letture lasciate a chiunque sia autenticato: sono i dati che l'app mostra
// già in giro per l'interfaccia (nome del laboratorio, presenza di un logo), non
// contengono nulla di riservato e non permettono di cambiare niente.
settingsRouter.get("/company", async (_req, res) => {
    res.json(await getCompanySettings());
});

settingsRouter.get("/logo", async (_req, res) => {
    res.json(await getLogoStatus());
});

// I colori delle righe di stato li vede chiunque (colorano le tabelle di tutti); cambiarli è
// dell'amministratore (PUT sotto).
settingsRouter.get("/status-colors", async (_req, res) => {
    res.json(await getStatusColors());
});

// Dopo quanti giorni le voci tolte da «Da acquistare» si cancellano da sole: la pagina lo scrive
// sotto lo storico, per chiunque la usi. Solo la lettura; cambiarlo è dell'amministratore (PUT sotto).
settingsRouter.get("/purchases/retention", async (_req, res) => {
    res.json({ historyDays: await getPurchaseHistoryDays() });
});

// L'aggiornamento lo avvia un amministratore da un solo browser, ma ricostruisce i container
// per tutti: chi sta lavorando altrove deve fermarsi e ricaricare, quindi ogni sessione
// autenticata deve poter sapere se è in corso. Esce solo lo stato, la fase corrente e a che punto è la ricostruzione: commit installato, log e
// messaggio d'errore restano su /update, riservato all'amministratore.
settingsRouter.get("/update-state", async (_req, res) => {
    const { state, phase, build } = await getUpdateStatus();
    res.json({ state, phase, build, scheduledAt: await getScheduledAt() });
});

// Le informazioni sugli aggiornamenti per chi non è amministratore (Impostazioni > Aggiornamenti,
// in sola lettura): versione installata e disponibile, date delle ultime verifica e aggiornamento.
// Niente hash dei commit, messaggio d'errore e log: restano su /update, riservato all'amministratore.
settingsRouter.get("/update-info", async (_req, res) => {
    const {
        state,
        currentVersion,
        remoteVersion,
        currentNotes,
        remoteNotes,
        updateAvailable,
        lastCheckedAt,
        lastUpdateAt,
        lastUpdateStatus,
    } = await getUpdateStatus();
    // Le note di rilascio sono quelle pubblicate su GitHub per tutti: niente di riservato.
    res.json({
        state,
        currentVersion,
        remoteVersion,
        currentNotes,
        remoteNotes,
        updateAvailable,
        lastCheckedAt,
        lastUpdateAt,
        lastUpdateStatus,
        scheduledAt: await getScheduledAt(),
    });
});

/**
 * Tutto il resto delle impostazioni è riservato all'amministratore.
 *
 * Prima bastava essere autenticati: un utente qualsiasi poteva scaricare un dump completo
 * del database - che contiene gli hash delle password di tutti e i segreti cifrati - leggere
 * il registro delle azioni altrui, riconfigurare NAS e SMTP e far partire connessioni verso
 * host e porte a scelta. Sono operazioni di amministrazione della macchina, non preferenze:
 * un singolo account compromesso non deve bastare per arrivarci.
 */
settingsRouter.use(requireAdmin);

// La guida "Primi passi" della dashboard: cosa resta da configurare dopo l'installazione.
settingsRouter.get("/setup", async (_req, res) => {
    res.json(await getSetupChecklist());
});

settingsRouter.post("/setup/dismiss", async (_req, res) => {
    await dismissSetupChecklist();
    res.json(await getSetupChecklist());
});

settingsRouter.get("/logs", async (_req, res) => {
    res.json(await listLogFiles());
});

// Prima di "/logs/:dayKey": "retention" non è una dayKey valida, ma Express la farebbe
// comunque cadere lì se questa rotta fosse registrata dopo.
settingsRouter.get("/logs/retention", async (_req, res) => {
    res.json({ maxDays: await getLogRetentionDays() });
});

settingsRouter.put("/logs/retention", validate({ body: logRetentionSchema }), async (req, res) => {
    const { maxDays } = req.body as { maxDays: number };

    res.json(await setLogRetentionDays(maxDays));
});

// La lettura sta più su, fra quelle aperte a tutti (serve alla nota della pagina «Da acquistare»).
settingsRouter.put(
    "/purchases/retention",
    auditAs("modificata conservazione storico Da acquistare"),
    validate({ body: purchaseRetentionSchema }),
    async (req, res) => {
        const { historyDays } = req.body as { historyDays: number };

        res.json(await setPurchaseHistoryDays(historyDays));
    }
);

settingsRouter.put(
    "/status-colors",
    auditAs("modificati colori di stato"),
    validate({ body: statusColorsSchema }),
    async (req, res) => {
        res.json(await setStatusColors(req.body as Record<string, string>));
    }
);

// Anche questa prima di "/logs/:dayKey", per lo stesso motivo di "retention" qui sopra.
settingsRouter.get("/logs/failed-logins", validate({ query: failedLoginsQuerySchema }), async (req, res) => {
    const { limit } = validatedQuery<typeof failedLoginsQuerySchema>(req);

    res.json(await listRecentFailedLogins(limit));
});

settingsRouter.get(
    "/logs/:dayKey",
    validate({ params: logDayKeyParamsSchema, query: logEntriesQuerySchema }),
    async (req, res) => {
        const { dayKey } = validatedParams<typeof logDayKeyParamsSchema>(req);
        const { page = 1, pageSize = 50, search } = validatedQuery<typeof logEntriesQuerySchema>(req);

        const allEntries = await readLogEntries(dayKey);
        const normalizedSearch = search?.toLowerCase();
        const filteredEntries = normalizedSearch
            ? allEntries.filter((entry) =>
                  `${entry.action} ${entry.ip} ${entry.user} ${entry.error ?? ""}`
                      .toLowerCase()
                      .includes(normalizedSearch)
              )
            : allEntries;

        const totalItems = filteredEntries.length;
        const startIndex = (page - 1) * pageSize;
        const items = filteredEntries.slice(startIndex, startIndex + pageSize);

        sendListResponse(res, { items, totalItems }, page, pageSize);
    }
);

settingsRouter.get("/logs/:dayKey/download", validate({ params: logDayKeyParamsSchema }), async (req, res) => {
    const { dayKey } = validatedParams<typeof logDayKeyParamsSchema>(req);
    const filePath = getLogFilePath(dayKey);

    res.download(filePath, path.basename(filePath), (error) => {
        if (error && !res.headersSent) {
            res.status(404).json({ message: "Log non trovato" });
        }
    });
});

settingsRouter.get("/backup", async (_req, res) => {
    res.json(await getBackupSettings());
});

settingsRouter.put("/backup", validate({ body: backupSettingsSchema }), async (req, res) => {
    res.json(await updateBackupSettings(req.body));
});

// Il dump parte in background: la risposta arriva subito con l'esecuzione, e la pagina segue le
// fasi su GET /backup/run (vedi services/backupRun.ts).
settingsRouter.post("/backup/run", async (_req, res) => {
    res.status(202).json(await startBackupRun());
});

settingsRouter.get("/backup/run", (_req, res) => {
    res.json({ run: getBackupRun() });
});

// Prova di un backup in un database temporaneo, in background come il dump: vedi
// services/backupRestoreTest.ts.
settingsRouter.post(
    "/backup/test",
    auditAs("avviata prova di un backup"),
    validate({ body: backupTestSchema }),
    async (req, res) => {
        res.status(202).json(await startRestoreTest(req.body.fileName));
    }
);

settingsRouter.get("/backup/test", (_req, res) => {
    res.json({ run: getRestoreTestRun() });
});

// File dei clienti sul NAS (services/customerFilesNas.ts): lo stato per il pannello, la copia a
// mano (di solito parte da sola dopo ogni backup) e il recupero dei file che mancano sul disco.
settingsRouter.get("/backup/customer-files", async (_req, res) => {
    res.json(await getCustomerFilesNasStatus());
});

settingsRouter.post(
    "/backup/customer-files/sync",
    auditAs("avviata copia dei file dei clienti sul NAS"),
    async (_req, res) => {
        const status = await getCustomerFilesNasStatus();

        if (!status.nasEnabled) {
            res.status(400).json({ message: "La copia sul NAS non è attiva" });
            return;
        }

        if (!startCustomerFilesNasSync({ forcePurge: true })) {
            res.status(409).json({ message: "È già in corso una copia o un recupero dei file dei clienti" });
            return;
        }

        res.status(202).json(await getCustomerFilesNasStatus());
    }
);

settingsRouter.post(
    "/backup/customer-files/recover",
    auditAs("avviato recupero dei file dei clienti dal NAS"),
    async (_req, res) => {
        await startCustomerFilesRecovery();
        res.status(202).json(await getCustomerFilesNasStatus());
    }
);

settingsRouter.post("/backup/smb/test", validate({ body: smbTestSchema }), async (req, res) => {
    await testSmbConnection(req.body);
    res.json({ message: "Connessione al NAS riuscita" });
});

// Espone la chiave che cifra l'archivio di backup, cosi l'amministratore puo copiarla e
// conservarla altrove: e l'unico modo per ripristinare un backup se questo server viene
// perso insieme al suo disco (vedi services/backupKey.ts). Richiede di nuovo la password,
// come il ripristino: e la chiave che rende leggibile qualsiasi backup rubato dal NAS, quindi
// una sessione admin rubata non deve bastare a esportarla.
settingsRouter.post("/backup/key", validate({ body: backupKeyExportSchema }), async (req, res) => {
    await assertOwnPassword(req.user!.id, req.body.password);
    res.json({ key: await exportBackupKey() });
});

settingsRouter.put("/company", validate({ body: companySettingsSchema }), async (req, res) => {
    const previousTimeZone = (await getCompanySettings()).timeZone;
    const saved = await updateCompanySettings(req.body);
    await markCompanySaved();

    // Il prossimo backup automatico era stato calcolato con l'ora del fuso precedente.
    if (saved.timeZone !== previousTimeZone) {
        await refreshBackupSchedule(previousTimeZone);
    }

    res.json(saved);
});

settingsRouter.get("/email", async (_req, res) => {
    res.json(await getEmailSettings());
});

settingsRouter.put("/email", validate({ body: emailSettingsSchema }), async (req, res) => {
    res.json(await updateEmailSettings(req.body));
});

settingsRouter.post("/email/test", validate({ body: emailTestSchema }), async (req, res) => {
    await testEmailConnection(req.body);
    res.json({ message: `Email di prova inviata con successo a ${req.body.fromEmail}` });
});

settingsRouter.post("/logo", logoUpload.single("logo"), async (req, res) => {
    if (!req.file) {
        res.status(400).json({ message: "Nessun file caricato" });
        return;
    }

    res.status(201).json(await saveLogo(req.file.buffer));
});

settingsRouter.delete("/logo", async (_req, res) => {
    res.json(await resetLogo());
});

settingsRouter.get("/backup/list", async (_req, res) => {
    res.json(await listBackupDumps());
});

settingsRouter.get("/backup/download/:fileName", async (req, res) => {
    const filePath = await getBackupDumpPath(req.params.fileName);

    res.download(filePath, path.basename(filePath), (error) => {
        if (error && !res.headersSent) {
            res.status(404).json({ message: "File di dump non trovato" });
        }
    });
});

settingsRouter.post("/backup/restore", validate({ body: backupRestoreSchema }), async (req, res) => {
    const { fileName, resetSchema, backupKey, password, allowUnencrypted } = req.body as {
        fileName: string;
        resetSchema: boolean;
        backupKey?: string;
        password: string;
        allowUnencrypted?: boolean;
    };

    await assertOwnPassword(req.user!.id, password);
    res.json(await restoreBackupFromExisting(fileName, resetSchema, backupKey, allowUnencrypted));
});

settingsRouter.post("/backup/restore/upload", dumpUpload.single("dump"), async (req, res) => {
    if (!req.file) {
        res.status(400).json({ message: "Nessun file caricato" });
        return;
    }

    const password = restorePasswordSchema.safeParse(req.body.password);

    if (!password.success) {
        res.status(400).json({ message: "Per ripristinare il database serve la tua password" });
        return;
    }

    await assertOwnPassword(req.user!.id, password.data);

    const resetSchema = req.body.resetSchema === "true";
    const backupKey = typeof req.body.backupKey === "string" ? req.body.backupKey.trim() || undefined : undefined;

    res.json(
        await restoreBackupFromUpload(
            req.file.buffer,
            req.file.originalname,
            resetSchema,
            backupKey,
            req.body.allowUnencrypted === "true"
        )
    );
});

// Le rotte di aggiornamento sono il caso più delicato di tutti: non modificano una
// preferenza, eseguono sull'host il codice dell'ultima versione firmata (tag vX.Y.Z) e
// ricostruiscono lo stack. Come il resto del router, sono coperte dal requireAdmin qui sopra.
const sendSlotMessage = "Troppe email inviate nell'ultima ora. Riprova più tardi.";

/** Un avviso di prova, con le impostazioni salvate: dice se gli avvisi arrivano davvero a qualcuno. */
settingsRouter.post("/email/test-alert", auditAs("inviata prova all'indirizzo degli avvisi"), async (req, res) => {
    const to = await getAlertRecipient();

    if (!to) {
        res.status(400).json({ message: "Manca un indirizzo: scrivi l'email per gli avvisi o quella dell'azienda" });
        return;
    }

    if (!consumeEmailSendSlot(String(req.user!.id))) {
        res.status(429).json({ message: sendSlotMessage });
        return;
    }

    await sendEmail({
        kind: "alert",
        to,
        subject: "Avviso di prova - EasyLab",
        text: "Questo è un avviso di prova. A questo indirizzo arrivano gli avvisi di EasyLab: accessi da nuovi dispositivi, sicurezza degli account, backup falliti e spazio su disco.",
    });
    res.json({ message: `Avviso di prova inviato a ${to}` });
});

const emailLogQuerySchema = z
    .object({
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(maxPageSize).default(10),
    })
    .strict();

settingsRouter.get("/email/log", validate({ query: emailLogQuerySchema }), async (req, res) => {
    const { page, pageSize } = emailLogQuerySchema.parse(req.query);

    sendListResponse(res, await listEmailLog({ page, pageSize }), page, pageSize);
});

/**
 * Rimanda un'email di sistema così com'era, come invio nuovo nel registro: gli avvisi già segnati
 * come conclusi (noleggi, promemoria) non cambiano. Un avviso del laboratorio va all'indirizzo di
 * oggi, che può essere stato corretto proprio perché quello di allora era sbagliato.
 */
settingsRouter.post(
    "/email/log/:id/resend",
    auditAs("reinviata email"),
    validate({ params: idParamsSchema }),
    async (req, res) => {
        const [entry] = await getEmailLogById(getIdParam(req));

        if (!entry) {
            res.status(404).json({ message: "Email non trovata nel registro" });
            return;
        }

        if (entry.body === null) {
            res.status(400).json({
                message: "Le email ai clienti si reinviano dalla scheda dell'intervento o del contratto",
            });
            return;
        }

        if (!consumeEmailSendSlot(String(req.user!.id))) {
            res.status(429).json({ message: sendSlotMessage });
            return;
        }

        const to = (entry.kind === "alert" && (await getAlertRecipient())) || entry.recipient;

        setAuditSubject(res, `#${entry.id} ${entry.subject}`);
        await sendEmail({
            kind: entry.kind,
            link: entry.link ?? undefined,
            to,
            subject: entry.subject,
            text: entry.body,
        });
        res.json({ message: `Email reinviata a ${to}` });
    }
);

// Gli automatismi del server (backup, avvisi, pulizie) e com'è andato l'ultimo giro.
settingsRouter.get("/jobs", async (_req, res) => {
    res.json(await getJobsOverview());
});

settingsRouter.get("/update", async (_req, res) => {
    res.json({ ...(await getUpdateStatus()), schedule: await getUpdateSchedule() });
});

// Sola lettura di spazio su disco e database: sotto il requireAdmin, e le GET non finiscono nel registro azioni.
settingsRouter.get("/system", async (_req, res) => {
    res.json(await getSystemStatus());
});

settingsRouter.post("/update/run", async (_req, res) => {
    res.status(202).json(await runUpdateNow());
});

// Data e ora sono quelle del laboratorio; la conversione in istante (e i controlli su passato,
// 30 giorni e ora legale) sta in `scheduleUpdate`.
const updateScheduleSchema = z
    .object({
        date: daySchema("Data non valida"),
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Ora non valida"),
    })
    .strict();

settingsRouter.put(
    "/update/schedule",
    auditAs("programmato aggiornamento"),
    validate({ body: updateScheduleSchema }),
    async (req, res) => {
        res.json(await scheduleUpdate(req.body, req.user!.username));
    }
);

settingsRouter.delete("/update/schedule", auditAs("annullato aggiornamento programmato"), async (_req, res) => {
    res.json(await cancelScheduledUpdate());
});

settingsRouter.post("/update/check", async (_req, res) => {
    res.status(202).json(await requestUpdateCheck());
});

export default settingsRouter;
