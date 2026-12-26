import { auditAs, describeSubject, setAuditSubject } from "../middleware/auditContext";
import { Router, type Request, type RequestHandler, type Response } from "express";
import { z } from "zod";
import {
    createIntervention,
    deleteInterventionById,
    getInterventionById,
    getInterventionDetailById,
    listInterventions,
    updateInterventionById,
} from "../db/queries/intervention";
import { getContractById } from "../db/queries/contract";
import { recheckAssistanceHours } from "../services/assistanceHours";
import { sendEmail } from "../services/emailManager";
import { runExclusive } from "../services/exclusive";
import { consumeEmailSendSlot } from "../services/emailSendRateLimit";
import { buildInterventionEmail } from "../services/interventionEmail";
import {
    formatInterventionPayment,
    formatInterventionSettlement,
    formatInterventionStatus,
    formatInterventionType,
} from "../services/interventionLabels";
import { loadPrintableLogo } from "../services/logoManager";
import { getAppTimeZone } from "../config/lab";
import { idParamsSchema, pagedListQuerySchema, sendListResponse } from "./crudRouter";
import { getIdParam, validate, validatedQuery } from "./validation";
import { validateSharedInvoice } from "./sharedInvoice";
import { mergeIntervention, newInterventionRow, toInterventionUpdate } from "../services/interventionMerge";
import {
    createPrintPdfBuffer,
    loadInterventionPrintContext,
    toInterventionDetailDto,
} from "../services/interventionPrint";
import {
    isCatchAllIssueId,
    validateContractLink,
    validateDeviceLink,
    validateInterventionRow,
} from "../services/interventionRules";
import { getCachedInterventionStats } from "../services/interventionStatsCache";
import { toCsvInChunks } from "../services/csv";
import { exportRowLimit } from "../db/queries/pagination";
import {
    interventionSettlements,
    interventionStatuses,
    interventionTypes,
    paymentMethods,
    type InterventionType,
} from "../db/schema";
import { daySchema, idSchema, monthSchema, priceSchema, timeSchema } from "./fieldSchemas";

const interventionsRouter = Router();

// Riferimento che lega l'allegato inline all'`<img src="cid:...">` del corpo HTML.
const logoContentId = "logo-laboratorio";

// Le due liste (valori ammessi di `type` e `status`) vivono una sola volta in `db/schema.ts`,
// insieme al tipo della colonna: prima erano riscritte identiche qui, in
// `services/interventionLabels.ts`, `db/queries/intervention.ts` e `routes/summaryPrint.ts`.
const isLab = (intervention: { type: InterventionType }) => intervention.type === "lab";

const interventionSortFields = ["createdAt", "interventionDate", "customer", "status"] as const;

// I campi comuni a ogni lista arrivano da `pagedListQuerySchema`, qui si
// aggiungono solo i filtri specifici degli interventi.
const interventionListQuerySchema = pagedListQuerySchema.extend({
    // Il filtro "Stato" della tabella: aperti, oppure una chiusura (0054). `scheduled` e
    // `completed` restano validi per i link salvati prima.
    status: z.enum(["all", "open", ...interventionStatuses, ...interventionSettlements]).optional(),
    type: z.enum(["all", ...interventionTypes]).optional(),
    dateFrom: daySchema().optional(),
    dateTo: daySchema().optional(),
    scheduledDate: daySchema().optional(),
    // Intervallo sulla data dell'intervento, che è cosa diversa da `dateFrom`/`dateTo`:
    // quelli filtrano la data di creazione. Li usa il calendario per caricare solo il
    // periodo che sta mostrando invece dell'intera tabella.
    scheduledFrom: daySchema().optional(),
    scheduledTo: daySchema().optional(),
    // Filtro per collaboratore: è la persona che esegue l'intervento, e la sua scheda
    // elenca quelli assegnati a lui.
    collaboratorId: idSchema.optional(),
    // E per tecnico esterno (laboratori), per la sua scheda.
    technicianId: idSchema.optional(),
    // E per cliente, per la sua pagina degli interventi.
    customerId: idSchema.optional(),
    // E per contratto, per l'elenco degli interventi collegati nella pagina del contratto.
    contractId: idSchema.optional(),
    // Filtro dei soli interventi pagati, da fatturare e non ancora fatturati: è quello che apre
    // la card "Da fatturare" della dashboard (stessa regola di `getInterventionStats`).
    billing: z.enum(["to_invoice"]).optional(),
    sortBy: z.enum(interventionSortFields).optional(),
});

const interventionBodySchema = z
    .object({
        type: z.enum(interventionTypes),
        // Facoltativa nello schema perché un intervento solo programmato non l'ha ancora;
        // l'obbligo negli altri due stati è applicato più sotto, dove si conosce lo stato.
        description: z.string().trim().max(4000).nullable().optional(),
        // Solo per gli interventi in sede o da remoto: le consegne materiale lo ignorano.
        problem: z.string().trim().max(4000).nullable().optional(),
        // Annotazioni libere: facoltative sempre, per qualunque tipo e stato.
        note: z.string().trim().max(4000).nullable().optional(),
        // Facoltativo: alcuni interventi (es. consegne materiale) non hanno un prezzo da segnare.
        price: priceSchema.nullable().optional(),
        // Come si è pagato: contanti, carta, oppure `non_paid` ("con la fattura" se da fatturare).
        paymentMethod: z.enum(paymentMethods).optional(),
        // La chiusura (0054): NULL vuol dire aperto. Lo stato non si scrive più dal corpo: lo ricava
        // il server da qui (`statusOf`), e il database li tiene legati.
        settlement: z.enum(interventionSettlements).nullable().optional(),
        // Numero e data della fattura: contano solo per un intervento fatturato.
        invoiceNumber: z.string().trim().max(30).nullable().optional(),
        invoiceDate: daySchema().nullable().optional(),
        customerId: idSchema,
        // Obbligatorio tranne che su un laboratorio aperto (`validateInterventionRow`).
        collaboratorId: idSchema.nullable().optional(),
        // Solo laboratorio (0066): sugli altri tipi il server li azzera. Dispositivo e difetto sono
        // dai cataloghi; con il difetto «Altro» il testo libero sta in `problem`.
        deviceId: idSchema.nullable().optional(),
        issueId: idSchema.nullable().optional(),
        password: z.string().trim().max(255).nullable().optional(),
        dataBackup: z.boolean().optional(),
        charger: z.boolean().optional(),
        alerted: z.boolean().optional(),
        pickedUp: z.boolean().optional(),
        // Il tecnico esterno: il compenso c'è solo con il tecnico (`validateInterventionRow`).
        technicianId: idSchema.nullable().optional(),
        technicianPrice: priceSchema.nullable().optional(),
        // Il contratto di assistenza a cui imputare le ore: facoltativo. Le regole sul
        // collegamento (tipo, stato, periodo, cliente) stanno in `validateContractLink`.
        contractId: idSchema.nullable().optional(),
        // Il dispositivo del cliente su cui si è intervenuti, facoltativo, con o senza contratto
        // (regole in `validateDeviceLink`).
        customerDeviceId: idSchema.nullable().optional(),
        interventionDate: daySchema().nullable().optional(),
        startTime: timeSchema.nullable().optional(),
        endTime: timeSchema.nullable().optional(),
    })
    .strict();

/** Il mese (`YYYY-MM`) di un giorno `YYYY-MM-DD`, la chiave su cui si contano le ore. */
const monthOf = (day: string | null | undefined) => day?.slice(0, 7) ?? null;

type InterventionBody = z.output<typeof interventionBodySchema>;

const interventionUpdateBodySchema = interventionBodySchema.partial().refine((value) => Object.keys(value).length > 0, {
    message: "È necessario specificare almeno un campo",
});

interventionsRouter.get("/", validate({ query: interventionListQuerySchema }), async (req, res) => {
    // Il tipo viene dallo schema, come in `il vecchio reports.ts`: l'export qui sotto, con la sua copia
    // scritta a mano, accettava `scheduledDate` ma non lo passava alla query.
    const query = validatedQuery<typeof interventionListQuerySchema>(req);

    const interventions = await listInterventions({
        ...query,
        status: query.status ?? "all",
        type: query.type ?? "all",
        timeZone: await getAppTimeZone(),
    });

    sendListResponse(res, interventions, query.page, query.pageSize);
});

// Come in `il vecchio reports.ts`: gli stessi filtri della lista meno pagina e dimensione pagina, perché
// l'export scarichi tutto ciò che li passa e non una schermata sola.
const interventionExportQuerySchema = interventionListQuerySchema.omit({ page: true, pageSize: true });

// Prima di "/:id": un percorso a un solo segmento come "/export.csv" finirebbe altrimenti
// nella rotta del dettaglio, che lo rifiuterebbe come id non numerico.
interventionsRouter.get("/export.csv", validate({ query: interventionExportQuerySchema }), async (req, res) => {
    const query = validatedQuery<typeof interventionExportQuerySchema>(req);

    const timeZone = await getAppTimeZone();
    const interventions = await listInterventions({
        ...query,
        status: query.status ?? "all",
        type: query.type ?? "all",
        timeZone,
        unpaginatedLimit: exportRowLimit,
    });
    const rows = Array.isArray(interventions) ? interventions : interventions.items;

    const csv = await toCsvInChunks(
        rows,
        [
            { header: "ID", value: (intervention) => intervention.id },
            { header: "Cliente", value: (intervention) => intervention.customer },
            { header: "Telefono cliente", value: (intervention) => intervention.customerPhone, asText: true },
            { header: "Collaboratore", value: (intervention) => intervention.collaborator },
            { header: "Tipo", value: (intervention) => formatInterventionType(intervention.type) },
            {
                header: "Stato",
                value: (intervention) => formatInterventionStatus(intervention.status),
            },
            { header: "Data intervento", value: (intervention) => intervention.interventionDate },
            { header: "Ora inizio", value: (intervention) => intervention.startTime },
            { header: "Ora fine", value: (intervention) => intervention.endTime },
            { header: "Problema", value: (intervention) => intervention.problem },
            { header: "Descrizione", value: (intervention) => intervention.description },
            { header: "Note", value: (intervention) => intervention.note },
            { header: "Prezzo", value: (intervention) => intervention.price },
            // Solo laboratorio (vuoti sugli altri tipi). La password dei dispositivi esce qui: l'export è tracciato.
            { header: "Dispositivo", value: (intervention) => intervention.device },
            { header: "Difetto", value: (intervention) => intervention.issue },
            { header: "Password", value: (intervention) => intervention.password },
            { header: "Backup dati", value: (intervention) => (isLab(intervention) ? intervention.dataBackup : null) },
            { header: "Caricabatterie", value: (intervention) => (isLab(intervention) ? intervention.charger : null) },
            { header: "Avvisato", value: (intervention) => (isLab(intervention) ? intervention.alerted : null) },
            { header: "Ritirato", value: (intervention) => (isLab(intervention) ? intervention.pickedUp : null) },
            { header: "Tecnico esterno", value: (intervention) => intervention.technicianName },
            { header: "Prezzo tecnico", value: (intervention) => intervention.technicianPrice },
            {
                header: "Chiusura",
                value: (intervention) => formatInterventionSettlement(intervention.settlement),
            },
            {
                header: "Pagamento",
                value: (intervention) => formatInterventionPayment(intervention.settlement, intervention.paymentMethod),
            },
            { header: "Numero fattura", value: (intervention) => intervention.invoiceNumber, asText: true },
            { header: "Data fattura", value: (intervention) => intervention.invoiceDate },
            { header: "Creato il", value: (intervention) => intervention.createdAt },
        ],
        { timeZone }
    );

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=interventi.csv");
    res.send(csv);
});

const interventionStatsQuerySchema = z.object({
    month: monthSchema.optional(),
});

interventionsRouter.get("/stats", validate({ query: interventionStatsQuerySchema }), async (req, res) => {
    const { month } = validatedQuery<typeof interventionStatsQuerySchema>(req);
    const stats = await getCachedInterventionStats(month, await getAppTimeZone());

    res.json(stats);
});

interventionsRouter.get("/:id/print", validate({ params: idParamsSchema }), async (req, res) => {
    const id = getIdParam(req);

    const context = await loadInterventionPrintContext(id);

    if (!context) {
        res.status(404).json({ message: "Intervento non trovato" });
        return;
    }

    const pdfBuffer = await createPrintPdfBuffer(context);

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `inline; filename=intervento-${id}.pdf`);
    res.send(pdfBuffer);
});

interventionsRouter.post(
    "/:id/send-email",
    auditAs("inviata ricevuta intervento al cliente"),
    validate({ params: idParamsSchema }),
    async (req, res) => {
        const id = getIdParam(req);
        setAuditSubject(res, describeSubject(id));

        // Vedi services/emailSendRateLimit.ts. La rotta sta dietro `requireAuth`, quindi l'utente
        // c'è sempre; il ripiego tiene comunque in un unico contatore le chiamate senza utente.
        if (!consumeEmailSendSlot(String(req.user?.id ?? "senza-utente"))) {
            res.status(429).json({ message: "Troppe email inviate nell'ultima ora. Riprova più tardi." });
            return;
        }

        const context = await loadInterventionPrintContext(id);

        if (!context) {
            res.status(404).json({ message: "Intervento non trovato" });
            return;
        }

        setAuditSubject(res, describeSubject(id, context.customerName));

        if (!context.customerEmail) {
            res.status(400).json({ message: "Il cliente non ha un indirizzo email configurato" });
            return;
        }

        const [pdfBuffer, logo] = await Promise.all([createPrintPdfBuffer(context), loadPrintableLogo()]);

        const email = buildInterventionEmail({
            customerName: context.customerName,
            labName: context.labName,
            labEmail: context.labEmail,
            labAddress: context.labAddress,
            labPhone: context.labPhone,
            type: context.type,
            day: context.emailDay,
            logoCid: logo ? logoContentId : null,
        });

        await sendEmail({
            kind: "customer",
            link: `/interventions/${id}`,
            to: context.customerEmail,
            // Il testo invita a rispondere: la risposta deve arrivare al laboratorio, anche quando
            // il mittente SMTP è un'altra casella. Senza email del laboratorio si torna al mittente.
            replyTo: context.labEmail.trim() || undefined,
            subject: email.subject,
            text: email.text,
            html: email.html,
            attachments: [
                {
                    // Il cliente archivia il PDF per data, non per numero di pratica.
                    filename: `intervento-${context.emailDay}.pdf`,
                    content: pdfBuffer,
                    contentType: "application/pdf",
                },
                ...(logo
                    ? [{ filename: "logo", content: logo.content, contentType: logo.contentType, cid: logoContentId }]
                    : []),
            ],
        });

        res.json({ message: "Email inviata con successo" });
    }
);

/** L'intervento con i nomi di cliente e collaboratore: vedi `getInterventionDetailById`. */
interventionsRouter.get("/:id", validate({ params: idParamsSchema }), async (req, res) => {
    const id = getIdParam(req);
    const [intervention] = await getInterventionDetailById(id);

    if (!intervention) {
        res.status(404).json({ message: "Intervento non trovato" });
        return;
    }

    res.json(toInterventionDetailDto(intervention));
});

/**
 * Creazioni e modifiche una alla volta: la modifica unisce il corpo alla riga letta prima, e il
 * controllo del numero di fattura guarda le altre righe. Due salvataggi insieme partivano dagli
 * stessi dati, e il secondo annullava il primo o ripeteva la fattura.
 */
const oneAtATime =
    (handler: (req: Request, res: Response) => Promise<void>): RequestHandler =>
    (req, res) =>
        runExclusive("interventions", () => handler(req, res));

interventionsRouter.post(
    "/",
    auditAs("creato intervento"),
    validate({ body: interventionBodySchema }),
    oneAtATime(async (req, res) => {
        const body = req.body as InterventionBody;
        const normalizedIntervention = newInterventionRow(body);

        const validationFailure = validateInterventionRow({
            ...normalizedIntervention,
            issueIsCatchAll: body.type === "lab" && (await isCatchAllIssueId(normalizedIntervention.issueId)),
        });

        if (validationFailure) {
            res.status(400).json({ message: validationFailure.message, field: validationFailure.field });
            return;
        }

        if (normalizedIntervention.contractId !== null) {
            const [contract] = await getContractById(normalizedIntervention.contractId, await getAppTimeZone());
            const linkFailure = validateContractLink(normalizedIntervention, contract);

            if (linkFailure) {
                res.status(400).json({ message: linkFailure.message, field: linkFailure.field });
                return;
            }
        }

        const invoiceFailure = await validateSharedInvoice({
            selfId: null,
            ...normalizedIntervention,
        });

        if (invoiceFailure) {
            res.status(400).json({ message: invoiceFailure.message, field: invoiceFailure.field });
            return;
        }

        const deviceFailure = await validateDeviceLink(
            normalizedIntervention.type,
            normalizedIntervention.customerId,
            normalizedIntervention.customerDeviceId
        );

        if (deviceFailure) {
            res.status(400).json({ message: deviceFailure.message, field: deviceFailure.field });
            return;
        }

        // `req.user` c'è sempre (`requireAuth` in app.ts): serve alla cassa.
        const createdIntervention = await createIntervention(
            // La data c'è: senza, `validateInterventionRow` ha già risposto con un errore.
            { ...normalizedIntervention, interventionDate: normalizedIntervention.interventionDate! },
            req.user!.id
        );

        await recheckAssistanceHours([
            { contractId: createdIntervention[0].contractId, month: monthOf(createdIntervention[0].interventionDate) },
        ]);

        setAuditSubject(res, describeSubject(createdIntervention[0].id));
        res.status(201).json(createdIntervention[0]);
    })
);

interventionsRouter.put(
    "/:id",
    auditAs("modificato intervento"),
    validate({ params: idParamsSchema, body: interventionUpdateBodySchema }),
    oneAtATime(async (req, res) => {
        const id = getIdParam(req);
        const existingRows = await getInterventionById(id);

        if (existingRows.length === 0) {
            res.status(404).json({ message: "Intervento non trovato" });
            return;
        }

        const existing = existingRows[0];
        const body = req.body as Partial<InterventionBody>;
        const next = mergeIntervention(existing, body);

        // La combinazione da validare nasce dall'unione del corpo parziale con la riga
        // esistente, appena calcolata qui sopra: `validateInterventionRow` applica le stesse
        // regole di dominio della POST, sulla riga risultante di questa PUT.
        const validationFailure = validateInterventionRow({
            ...next,
            issueIsCatchAll: next.type === "lab" && (await isCatchAllIssueId(next.issueId)),
        });

        if (validationFailure) {
            res.status(400).json({ message: validationFailure.message, field: validationFailure.field });
            return;
        }

        const invoiceFailure = await validateSharedInvoice({
            selfId: id,
            ...next,
        });

        if (invoiceFailure) {
            res.status(400).json({ message: invoiceFailure.message, field: invoiceFailure.field });
            return;
        }

        // Il collegamento si ricontrolla solo se è cambiato qualcosa che lo riguarda: altrimenti
        // correggere una nota su un vecchio intervento fallirebbe perché nel frattempo il
        // contratto è scaduto o è stato annullato.
        const linkChanged =
            next.contractId !== existing.contractId ||
            next.customerId !== existing.customerId ||
            next.interventionDate !== existing.interventionDate ||
            next.type !== existing.type;

        if (next.contractId != null && linkChanged) {
            const [contract] = await getContractById(next.contractId, await getAppTimeZone());
            const linkFailure = validateContractLink(next, contract);

            if (linkFailure) {
                res.status(400).json({ message: linkFailure.message, field: linkFailure.field });
                return;
            }
        }

        // Come per il contratto: si ricontrolla solo se è cambiato qualcosa che lo riguarda (dispositivo,
        // cliente o tipo): un laboratorio già salvato con un dispositivo si corregge senza errori.
        if (
            next.customerDeviceId !== existing.customerDeviceId ||
            next.customerId !== existing.customerId ||
            next.type !== existing.type
        ) {
            const deviceFailure = await validateDeviceLink(next.type, next.customerId, next.customerDeviceId);

            if (deviceFailure) {
                res.status(400).json({ message: deviceFailure.message, field: deviceFailure.field });
                return;
            }
        }

        const updatedIntervention = await updateInterventionById(
            id,
            { ...body, ...toInterventionUpdate(next), interventionDate: next.interventionDate! },
            req.user!.id
        );

        if (updatedIntervention.length === 0) {
            res.status(404).json({ message: "Intervento non trovato" });
            return;
        }

        // Un cambio di contratto, di data o di stato sposta ore fra mesi e contratti: si
        // ricalcolano sia il posto di partenza sia quello di arrivo.
        await recheckAssistanceHours([
            { contractId: existing.contractId, month: monthOf(existing.interventionDate) },
            { contractId: updatedIntervention[0].contractId, month: monthOf(updatedIntervention[0].interventionDate) },
        ]);

        setAuditSubject(res, describeSubject(updatedIntervention[0].id));
        res.json(updatedIntervention[0]);
    })
);

interventionsRouter.delete(
    "/:id",
    auditAs("eliminato intervento"),
    validate({ params: idParamsSchema }),
    async (req, res) => {
        const id = getIdParam(req);
        const deletedIntervention = await deleteInterventionById(id);

        if (deletedIntervention.length === 0) {
            res.status(404).json({ message: "Intervento non trovato" });
            return;
        }

        // Le ore dell'intervento tolto non contano più: gli avvisi del suo mese si riallineano.
        await recheckAssistanceHours([
            { contractId: deletedIntervention[0].contractId, month: monthOf(deletedIntervention[0].interventionDate) },
        ]);

        setAuditSubject(res, describeSubject(deletedIntervention[0].id));
        res.json(deletedIntervention[0]);
    }
);

export default interventionsRouter;
