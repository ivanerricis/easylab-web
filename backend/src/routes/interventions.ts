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
import { getIssueById } from "../db/queries/issue";
import { findCustomerDeviceIdsOfCustomer } from "../db/queries/customerDevice";
import { formatDeviceLine } from "../services/customerDeviceLabels";
import { consumingInterventionTypes, recheckAssistanceHours } from "../services/assistanceHours";
import { resolvePackage, type AssistancePackageRow } from "../services/assistancePackages";
import { sendEmail } from "../services/emailManager";
import { runExclusive } from "../services/exclusive";
import { consumeEmailSendSlot } from "../services/emailSendRateLimit";
import { buildInterventionEmail } from "../services/interventionEmail";
import { renderPdf } from "../services/pdf/pdfPool";
import { isCatchAllIssueDescription } from "../services/issueCatalog";
import {
    formatInterventionPayment,
    formatInterventionSettlement,
    formatInterventionStatus,
    formatInterventionType,
} from "../services/interventionLabels";
import { loadPrintableLogo } from "../services/logoManager";
import { getAppTimeZone, getLabConfig } from "../config/lab";
import { formatDateLabel, formatDayLabel, formatPhoneLabel } from "./formatting";
import { idParamsSchema, pagedListQuerySchema, sendListResponse } from "./crudRouter";
import { getIdParam, validate } from "./validation";
import { validateSharedInvoice } from "./sharedInvoice";
import { getCachedInterventionStats } from "../services/interventionStatsCache";
import { toCsvInChunks } from "../services/csv";
import { exportRowLimit } from "../db/queries/pagination";
import {
    interventionSettlements,
    interventionStatuses,
    interventionTypes,
    paymentMethods,
    type InterventionSettlement,
    type InterventionStatus,
    type InterventionType,
    type PaymentMethod,
} from "../db/schema";
import { daySchema, idSchema, monthSchema, priceSchema, timeSchema } from "./fieldSchemas";

const interventionsRouter = Router();

// Riferimento che lega l'allegato inline all'`<img src="cid:...">` del corpo HTML.
const logoContentId = "logo-laboratorio";

// Le due liste (valori ammessi di `type` e `status`) vivono una sola volta in `db/schema.ts`,
// insieme al tipo della colonna: prima erano riscritte identiche qui, in
// `services/interventionLabels.ts`, `db/queries/intervention.ts` e `routes/summaryPrint.ts`.
// Il problema riscontrato c'è per i tre tipi che lo prevedono; gli orari solo per i due in sede o da
// remoto: il laboratorio (0066) non ha orari, la sua ricevuta porta solo la data.
const onSiteInterventionTypes = new Set<InterventionType>(["customer_site", "remote", "lab"]);
const timedInterventionTypes = new Set<InterventionType>(["customer_site", "remote"]);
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

/**
 * Orari e assistenza effettuata sono i dati del lavoro svolto: nascono mentre lo si fa e si
 * completano alla fine, quindi sono obbligatori solo a intervento "completed" — né da
 * "scheduled". A "completed" restano obbligatori, altrimenti un
 * intervento potrebbe risultare chiuso senza che risulti cosa è stato fatto e quando.
 *
 * Il problema riscontrato non segue questa regola: si conosce già al momento della chiamata
 * del cliente, ed è il motivo per cui l'intervento viene programmato.
 */
const isCompletedStatus = (status?: InterventionStatus) => status === "completed";

/** La riga su cui `validateInterventionRow` applica le regole: vedi lì. */
type InterventionValidationRow = {
    type: InterventionType;
    status?: InterventionStatus;
    settlement?: InterventionSettlement | null;
    paymentMethod?: PaymentMethod;
    price?: number | null;
    invoiceNumber?: string | null;
    invoiceDate?: string | null;
    contractId?: number | null;
    collaboratorId?: number | null;
    interventionDate?: string | null;
    description?: string | null;
    problem?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    /** Solo laboratorio. `issueIsCatchAll`: il difetto scelto è «Altro» (lo ricava la rotta dal catalogo). */
    deviceId?: number | null;
    issueId?: number | null;
    issueIsCatchAll?: boolean;
    technicianId?: number | null;
    technicianPrice?: number | null;
};

type InterventionValidationFailure = {
    field:
        | "interventionDate"
        | "settlement"
        | "paymentMethod"
        | "price"
        | "invoiceNumber"
        | "invoiceDate"
        | "description"
        | "problem"
        | "collaboratorId"
        | "deviceId"
        | "issueId"
        | "technicianPrice"
        | "startTime"
        | "endTime"
        | "contractId"
        | "customerDeviceId";
    message: string;
};

/**
 * Le regole di dominio dell'intervento, applicate alla riga *risultante*: per la POST è il corpo
 * appena arrivato (che per una creazione è già la riga intera); per la PUT è l'unione del corpo
 * parziale con la riga esistente, calcolata dalla rotta prima di chiamare questa funzione.
 *
 * Prima erano scritte due volte — uno `.superRefine()` sullo schema di creazione, una sequenza
 * di `if` a mano sulla PUT — con la combinazione data/orari-mancanti che diceva due cose diverse
 * nei due posti. Un'unica funzione, chiamata identica dalle due rotte, rende impossibile che
 * tornino a dirsi cose diverse. Si ferma alla prima regola violata (come faceva già la PUT):
 * chi chiama la richiama dopo aver corretto, come per qualunque altro controllo del server.
 */
/** Un laboratorio con un tecnico esterno pagato (compenso maggiore di 0): il prezzo può essere 0. */
const labTechnicianIsPaid = (row: InterventionValidationRow) =>
    row.type === "lab" && row.technicianId != null && (row.technicianPrice ?? 0) > 0;

const priceWithTechnicianMessage =
    "Se il pagamento è in contanti o con carta, indica il prezzo (anche 0, se si incassa solo il lavoro tecnico)";

const validateInterventionRow = (row: InterventionValidationRow): InterventionValidationFailure | null => {
    if (!row.interventionDate) {
        return { field: "interventionDate", message: "La data dell'intervento è obbligatoria" };
    }

    const settlement = row.settlement ?? null;
    const hasContract = row.contractId != null;

    // Con un contratto l'intervento si chiude solo come "Completato (contratto)", e senza contratto
    // quella chiusura non c'è. Il modulo avvisa prima di togliere un pagamento collegando un contratto.
    if (hasContract && settlement != null && settlement !== "contract") {
        return {
            field: "settlement",
            message: "Un intervento con contratto si chiude come «Completato (contratto)»",
        };
    }

    if (!hasContract && settlement === "contract") {
        return {
            field: "settlement",
            message: "«Completato (contratto)» si può scegliere solo con un contratto collegato",
        };
    }

    if (settlement === "paid" && (row.paymentMethod == null || row.paymentMethod === "non_paid")) {
        return { field: "paymentMethod", message: "Indica se è stato pagato in contanti o con carta" };
    }

    // Il prezzo conta solo quando si è incassato sul posto: lì è obbligatorio, come nei report. In un
    // laboratorio fatto da un tecnico esterno con il suo compenso, il prezzo dell'intervento può
    // essere 0: si incassa solo il lavoro tecnico (la cassa somma i due, `cashAmountOf`).
    if (
        (settlement === "paid" || settlement === "to_invoice" || settlement === "invoiced") &&
        (row.paymentMethod === "cash" || row.paymentMethod === "card")
    ) {
        if (labTechnicianIsPaid(row)) {
            if (row.price == null || row.price < 0) {
                return { field: "price", message: priceWithTechnicianMessage };
            }
        } else if (!(row.price != null && row.price > 0)) {
            return {
                field: "price",
                message: "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0",
            };
        }
    }

    if (settlement === "invoiced" && !row.invoiceNumber) {
        return { field: "invoiceNumber", message: "Il numero della fattura è obbligatorio" };
    }

    if (settlement === "invoiced" && !row.invoiceDate) {
        return { field: "invoiceDate", message: "La data della fattura è obbligatoria" };
    }

    const completed = isCompletedStatus(row.status);
    const isLab = row.type === "lab";

    // Il collaboratore: sempre obbligatorio, tranne su un laboratorio ancora aperto (0066).
    if (row.collaboratorId == null && !(isLab && settlement === null)) {
        return {
            field: "collaboratorId",
            message: isLab
                ? "Per chiudere un laboratorio è necessario indicare un collaboratore"
                : "Il collaboratore è obbligatorio",
        };
    }

    if (isLab) {
        return validateLabFields(row);
    }

    if (completed && !row.description) {
        return {
            field: "description",
            message: "La descrizione del lavoro svolto è obbligatoria quando l'intervento è completato",
        };
    }

    // Il problema riscontrato non segue la stessa regola di orari e lavoro svolto qui sopra: si
    // conosce già al momento della chiamata del cliente, ed è il motivo per cui l'intervento
    // viene programmato. Vale solo per gli interventi in sede o da remoto: le consegne
    // materiale non hanno né problema né orari.
    if (!onSiteInterventionTypes.has(row.type)) {
        return null;
    }

    if (!row.problem) {
        return { field: "problem", message: "Il problema riscontrato è obbligatorio" };
    }

    if (completed && !row.startTime) {
        return { field: "startTime", message: "L'ora di inizio è obbligatoria" };
    }

    if (completed && !row.endTime) {
        return { field: "endTime", message: "L'ora di fine è obbligatoria" };
    }

    // Vale anche quando non sono obbligatori: se gli orari ci sono, devono avere senso.
    if (row.startTime && row.endTime && row.startTime >= row.endTime) {
        return { field: "endTime", message: "L'ora di fine deve essere successiva all'ora di inizio" };
    }

    return null;
};

/**
 * Le regole del laboratorio (0066): dispositivo e difetto dai cataloghi, il problema scritto a mano
 * solo col difetto «Altro», niente orari, compenso del tecnico solo con il tecnico. La descrizione
 * del lavoro svolto non è obbligatoria nemmeno a chiusura: lo era sul report.
 */
const validateLabFields = (row: InterventionValidationRow): InterventionValidationFailure | null => {
    if (row.deviceId == null) {
        return { field: "deviceId", message: "Il dispositivo è obbligatorio" };
    }

    if (row.issueId == null) {
        return { field: "issueId", message: "Il difetto è obbligatorio" };
    }

    if (row.issueIsCatchAll && !row.problem?.trim()) {
        return { field: "problem", message: 'Con il difetto "Altro" va descritto il problema' };
    }

    if (row.startTime) {
        return { field: "startTime", message: "Il laboratorio non ha orari" };
    }

    if (row.endTime) {
        return { field: "endTime", message: "Il laboratorio non ha orari" };
    }

    if (row.technicianPrice != null && row.technicianId == null) {
        return { field: "technicianPrice", message: "Il compenso del tecnico va indicato insieme al tecnico" };
    }

    return null;
};

/**
 * I campi della chiusura come vanno scritti, ricavati dalla chiusura scelta: lo stato segue la
 * chiusura (aperto senza, completato con), e ciò che lo stato scelto non prevede si toglie al
 * salvataggio. Il prezzo resta solo con un pagamento in contanti o carta (sul laboratorio in ogni
 * stato tranne non dovuto), numero e data della fattura solo su un fatturato, il metodo di pagamento solo se si è pagato o si fattura.
 */
const settlementFields = (row: {
    type: InterventionType;
    settlement: InterventionSettlement | null;
    paymentMethod: PaymentMethod;
    price: number | null;
    invoiceNumber: string | null;
    invoiceDate: string | null;
}) => {
    const { settlement } = row;
    const keepsPayment = settlement === "paid" || settlement === "to_invoice" || settlement === "invoiced";
    const paymentMethod: PaymentMethod = keepsPayment ? row.paymentMethod : "non_paid";
    const invoiced = settlement === "invoiced";

    return {
        status: (settlement == null ? "scheduled" : "completed") as InterventionStatus,
        settlement,
        paymentMethod,
        // Il laboratorio tiene il prezzo in ogni stato tranne «non dovuto» (come i report: conta nel
        // fatturato e si scrive prima di chiudere); gli altri tipi solo con un pagamento.
        price:
            row.type === "lab"
                ? settlement === "not_due"
                    ? null
                    : row.price
                : paymentMethod === "non_paid"
                  ? null
                  : row.price,
        invoiceNumber: invoiced ? row.invoiceNumber || null : null,
        invoiceDate: invoiced ? row.invoiceDate || null : null,
    };
};

/** Il contratto com'è letto da `getContractById`, ridotto a ciò che il collegamento controlla. */
type LinkableContract = {
    type: string;
    customerId: number;
    effectiveStatus: string;
    startDate: string;
    endDate: string;
    package: AssistancePackageRow["package"] | null;
    priceCents: number | null;
} & Omit<AssistancePackageRow, "package" | "priceCents">;

/**
 * Le regole per collegare un intervento a un contratto, sulla riga risultante. Il cliente è già
 * imposto dalla chiave esterna composta `intervention_customer_contract_fk`, ma lì l'errore
 * sarebbe una violazione generica: qui si risponde con un 400 che dice cosa correggere.
 * `contract` è `undefined` se l'id non esiste.
 */
const validateContractLink = (
    row: { type: InterventionType; customerId: number; interventionDate?: string | null },
    contract: LinkableContract | undefined
): InterventionValidationFailure | null => {
    const fail = (message: string): InterventionValidationFailure => ({ field: "contractId", message });

    if (!contract) {
        return fail("Il contratto selezionato non esiste");
    }

    if (contract.type !== "assistance" || !contract.package) {
        return fail("Si può collegare solo un contratto di assistenza");
    }

    if (contract.customerId !== row.customerId) {
        return fail("Il contratto selezionato appartiene a un altro cliente");
    }

    // Lo stato effettivo, non quello salvato: un contratto attivo ma scaduto non vale più.
    if (contract.effectiveStatus !== "active") {
        return fail("Il contratto selezionato non è attivo");
    }

    // Fine esclusa: `endDate` è il giorno in cui il contratto risulta già scaduto.
    if (
        !row.interventionDate ||
        row.interventionDate < contract.startDate ||
        row.interventionDate >= contract.endDate
    ) {
        return fail("La data dell'intervento non rientra nel periodo del contratto");
    }

    const pack = resolvePackage({ ...contract, package: contract.package, priceCents: contract.priceCents ?? 0 });

    if (!consumingInterventionTypes(pack).includes(row.type)) {
        return fail("Questo tipo di intervento non consuma le ore del pacchetto del contratto selezionato");
    }

    return null;
};

/**
 * Il dispositivo dell'intervento è uno qualunque dei dispositivi del suo cliente, con o senza
 * contratto (dalla 0067). Il laboratorio non ne ha: ha il dispositivo del catalogo. Il cliente lo
 * fa rispettare anche il database (`intervention_customer_device_fk`); il laboratorio solo qui,
 * per non far fallire la migrazione su righe già salvate. Qui si risponde con un 400 chiaro.
 */
const validateDeviceLink = async (
    type: InterventionType,
    customerId: number,
    customerDeviceId: number | null
): Promise<InterventionValidationFailure | null> => {
    if (customerDeviceId == null) {
        return null;
    }

    const fail = (message: string): InterventionValidationFailure => ({ field: "customerDeviceId", message });

    if (type === "lab") {
        return fail("Il dispositivo del cliente non si indica per un intervento in laboratorio");
    }

    if (!(await findCustomerDeviceIdsOfCustomer(customerId, [customerDeviceId])).includes(customerDeviceId)) {
        return fail("Il dispositivo selezionato non è fra quelli del cliente");
    }

    return null;
};

/** Il mese (`YYYY-MM`) di un giorno `YYYY-MM-DD`, la chiave su cui si contano le ore. */
const monthOf = (day: string | null | undefined) => day?.slice(0, 7) ?? null;

const interventionUpdateBodySchema = interventionBodySchema.partial().refine((value) => Object.keys(value).length > 0, {
    message: "È necessario specificare almeno un campo",
});

interventionsRouter.get("/", validate({ query: interventionListQuerySchema }), async (req, res) => {
    // Il tipo viene dallo schema, come in `il vecchio reports.ts`: l'export qui sotto, con la sua copia
    // scritta a mano, accettava `scheduledDate` ma non lo passava alla query.
    const query = req.query as unknown as z.infer<typeof interventionListQuerySchema>;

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
    const query = req.query as unknown as z.infer<typeof interventionExportQuerySchema>;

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
    const { month } = req.query as unknown as { month?: string };
    const stats = await getCachedInterventionStats(month, await getAppTimeZone());

    res.json(stats);
});

const loadInterventionPrintContext = async (id: number) => {
    const [intervention] = await getInterventionDetailById(id);

    if (!intervention) {
        return null;
    }

    const customerName = intervention.customerName ?? "";
    const collaboratorName = intervention.collaboratorName ?? "";
    const { labName, labEmail, labAddress, labPhone, timeZone } = await getLabConfig();
    const { customerDevice } = toInterventionDetailDto(intervention);
    const customerPhoneLabel = formatPhoneLabel(intervention.customerPhoneNumber, intervention.customerPhoneSecondary);

    return {
        customerName,
        customerEmail: intervention.customerEmail?.trim() || null,
        labName,
        labEmail,
        labAddress,
        labPhone,
        type: intervention.type,
        // Il giorno dell'email, come YYYY-MM-DD: sempre quello dell'intervento, obbligatorio
        // dalla migration 0037_intervention_date_not_null. Uno solo per testo e nome
        // dell'allegato, così non possono dire due giorni diversi.
        emailDay: intervention.interventionDate,
        // Il laboratorio stampa la ricevuta di accettazione (dispositivo, difetto, caselle, importo):
        // è quella che aveva il report, con gli stessi dati presi dall'intervento.
        labReceiptData:
            intervention.type === "lab"
                ? {
                      id: intervention.id,
                      labName,
                      labEmail,
                      labAddress,
                      labPhone,
                      customerName,
                      customerPhone: customerPhoneLabel,
                      deviceName: intervention.device ?? "-",
                      /**
                       * Sulla ricevuta va scritto il problema, non l'etichetta con cui il laboratorio lo
                       * archivia: il testo scritto a mano se c'è (col difetto «Altro» è l'unico che dice
                       * qualcosa), altrimenti l'etichetta del difetto, che per gli altri è già una descrizione.
                       */
                      issueDescription: intervention.problem?.trim() || intervention.issue || "-",
                      serviceDescription: intervention.description,
                      note: intervention.note ?? "-",
                      password: intervention.password ?? "-",
                      dataBackup: intervention.dataBackup,
                      charger: intervention.charger,
                      alerted: intervention.alerted,
                      paymentMethod: intervention.paymentMethod,
                      settlement: intervention.settlement,
                      invoiceNumber: intervention.invoiceNumber,
                      invoiceDate: intervention.invoiceDate,
                      totalPrice: intervention.totalPrice ?? 0,
                      createdAtLabel: formatDateLabel(intervention.created_at, timeZone),
                  }
                : null,
        pdfData: {
            id: intervention.id,
            labName,
            labEmail,
            labAddress,
            labPhone,
            customerName,
            customerPhone: customerPhoneLabel,
            customerEmail: intervention.customerEmail?.trim() || "-",
            collaboratorName,
            type: intervention.type,
            status: intervention.status,
            description: intervention.description,
            problem: intervention.problem,
            note: intervention.note,
            price: intervention.price,
            settlement: intervention.settlement,
            paymentMethod: intervention.paymentMethod,
            invoiceNumber: intervention.invoiceNumber,
            invoiceDate: intervention.invoiceDate,
            deviceLine: customerDevice ? formatDeviceLine(customerDevice) : null,
            interventionDateLabel: formatDayLabel(intervention.interventionDate),
            startTime: intervention.startTime,
            endTime: intervention.endTime,
        },
    };
};

/** Il PDF dell'intervento: la ricevuta di accettazione per il laboratorio, la scheda per gli altri. */
const createPrintPdfBuffer = (context: NonNullable<Awaited<ReturnType<typeof loadInterventionPrintContext>>>) =>
    context.labReceiptData
        ? renderPdf("labReceipt", context.labReceiptData)
        : renderPdf("intervention", context.pdfData);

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

/** Le colonne piatte del dispositivo (left join) ripiegate in `customerDevice`, o `null` senza dispositivo. */
const toInterventionDetailDto = ({
    deviceType,
    deviceName,
    deviceSerialNumber,
    deviceModel,
    ...intervention
}: Awaited<ReturnType<typeof getInterventionDetailById>>[number]) => ({
    ...intervention,
    customerDevice:
        intervention.customerDeviceId != null && deviceType && deviceName
            ? {
                  id: intervention.customerDeviceId,
                  type: deviceType,
                  name: deviceName,
                  serialNumber: deviceSerialNumber,
                  model: deviceModel,
              }
            : null,
});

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

type LabFields = {
    deviceId: number | null;
    issueId: number | null;
    password: string | null;
    dataBackup: boolean;
    charger: boolean;
    alerted: boolean;
    pickedUp: boolean;
    technicianId: number | null;
    technicianPrice: number | null;
};

/** I campi del laboratorio di una riga che non lo è: vuoti, come li vuole `intervention_lab_only_fields_check`. */
const emptyLabFields: LabFields = {
    deviceId: null,
    issueId: null,
    password: null,
    dataBackup: false,
    charger: false,
    alerted: false,
    pickedUp: false,
    technicianId: null,
    technicianPrice: null,
};

/** Il difetto scelto è «Altro»? Lo dice il catalogo; un id inesistente lo scopre poi la chiave esterna. */
const isCatchAllIssueId = async (issueId: number | null | undefined) => {
    if (issueId == null) {
        return false;
    }

    const [issue] = await getIssueById(issueId);

    return issue != null && isCatchAllIssueDescription(issue.description);
};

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
        const isOnSite = onSiteInterventionTypes.has(req.body.type);
        const isTimed = timedInterventionTypes.has(req.body.type);
        const lab = req.body.type === "lab";

        /**
         * Un'unica riga normalizzata, non una per la validazione e una per la scrittura: prima
         * `isOnSite ? (x ?? null) : null`, `description || null` e il default dello stato erano
         * calcolati due volte identici, col rischio che una modifica futura li disallineasse.
         * Per una creazione il corpo appena arrivato È la riga risultante: vedi
         * `validateInterventionRow`, la stessa funzione che la PUT chiama sulla riga unione.
         * I campi del laboratorio sugli altri tipi si azzerano (0066).
         */
        const labFields: LabFields = lab
            ? {
                  deviceId: req.body.deviceId ?? null,
                  issueId: req.body.issueId ?? null,
                  password: req.body.password || null,
                  dataBackup: req.body.dataBackup ?? false,
                  charger: req.body.charger ?? false,
                  alerted: req.body.alerted ?? false,
                  pickedUp: req.body.pickedUp ?? false,
                  technicianId: req.body.technicianId ?? null,
                  technicianPrice: req.body.technicianPrice ?? null,
              }
            : emptyLabFields;

        const normalizedIntervention = {
            type: req.body.type,
            // Stringa vuota e campo assente sono la stessa cosa: "non ancora compilato" si
            // scrive NULL, come per `problem`.
            description: req.body.description || null,
            problem: isOnSite ? req.body.problem || null : null,
            note: req.body.note || null,
            ...settlementFields({
                type: req.body.type,
                settlement: req.body.settlement ?? null,
                paymentMethod: req.body.paymentMethod ?? "non_paid",
                price: req.body.price ?? null,
                invoiceNumber: req.body.invoiceNumber ?? null,
                invoiceDate: req.body.invoiceDate ?? null,
            }),
            customerId: req.body.customerId,
            collaboratorId: req.body.collaboratorId ?? null,
            contractId: req.body.contractId ?? null,
            customerDeviceId: req.body.customerDeviceId ?? null,
            interventionDate: req.body.interventionDate ?? null,
            // Il laboratorio non ha orari: se arrivano, la validazione li rifiuta.
            startTime: isTimed || lab ? (req.body.startTime ?? null) : null,
            endTime: isTimed || lab ? (req.body.endTime ?? null) : null,
            ...labFields,
        };

        const validationFailure = validateInterventionRow({
            ...normalizedIntervention,
            issueIsCatchAll: lab && (await isCatchAllIssueId(normalizedIntervention.issueId)),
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
        const createdIntervention = await createIntervention(normalizedIntervention, req.user!.id);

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
        const nextType: InterventionType = req.body.type ?? existing.type;
        const isOnSite = onSiteInterventionTypes.has(nextType);
        const isTimed = timedInterventionTypes.has(nextType);
        const lab = nextType === "lab";
        const nextInterventionDate =
            "interventionDate" in req.body ? (req.body.interventionDate ?? null) : existing.interventionDate;
        // Il laboratorio non ha orari: passando a «laboratorio» quelli esistenti si azzerano, e se il
        // corpo ne manda di nuovi la validazione li rifiuta.
        const nextStartTime = "startTime" in req.body ? (req.body.startTime ?? null) : lab ? null : existing.startTime;
        const nextEndTime = "endTime" in req.body ? (req.body.endTime ?? null) : lab ? null : existing.endTime;
        const nextProblem = "problem" in req.body ? (req.body.problem ?? null) : existing.problem;
        const nextSettlementFields = settlementFields({
            type: nextType,
            settlement: "settlement" in req.body ? (req.body.settlement ?? null) : existing.settlement,
            paymentMethod: req.body.paymentMethod ?? existing.paymentMethod,
            price: "price" in req.body ? (req.body.price ?? null) : existing.price,
            invoiceNumber: "invoiceNumber" in req.body ? (req.body.invoiceNumber ?? null) : existing.invoiceNumber,
            invoiceDate: "invoiceDate" in req.body ? (req.body.invoiceDate ?? null) : existing.invoiceDate,
        });
        const nextDescription = "description" in req.body ? req.body.description || null : existing.description;
        const nextNote = "note" in req.body ? req.body.note || null : existing.note;
        const nextContractId = "contractId" in req.body ? (req.body.contractId ?? null) : existing.contractId;
        const nextCustomerId = req.body.customerId ?? existing.customerId;
        const nextCollaboratorId =
            "collaboratorId" in req.body ? (req.body.collaboratorId ?? null) : existing.collaboratorId;
        const nextCustomerDeviceId =
            "customerDeviceId" in req.body ? (req.body.customerDeviceId ?? null) : (existing.customerDeviceId ?? null);
        // I campi del laboratorio: il corpo o la riga esistente; su un altro tipo si azzerano, anche
        // quando un laboratorio cambia tipo.
        const nextLabFields: LabFields = lab
            ? {
                  deviceId: "deviceId" in req.body ? (req.body.deviceId ?? null) : existing.deviceId,
                  issueId: "issueId" in req.body ? (req.body.issueId ?? null) : existing.issueId,
                  password: "password" in req.body ? req.body.password || null : existing.password,
                  dataBackup: req.body.dataBackup ?? existing.dataBackup,
                  charger: req.body.charger ?? existing.charger,
                  alerted: req.body.alerted ?? existing.alerted,
                  pickedUp: req.body.pickedUp ?? existing.pickedUp,
                  technicianId: "technicianId" in req.body ? (req.body.technicianId ?? null) : existing.technicianId,
                  technicianPrice:
                      "technicianPrice" in req.body ? (req.body.technicianPrice ?? null) : existing.technicianPrice,
              }
            : emptyLabFields;

        // La combinazione da validare nasce dall'unione del corpo parziale con la riga
        // esistente, appena calcolata qui sopra: `validateInterventionRow` applica le stesse
        // regole di dominio della POST, sulla riga risultante di questa PUT.
        const validationFailure = validateInterventionRow({
            type: nextType,
            ...nextSettlementFields,
            contractId: nextContractId,
            collaboratorId: nextCollaboratorId,
            interventionDate: nextInterventionDate,
            description: nextDescription,
            problem: nextProblem,
            startTime: nextStartTime,
            endTime: nextEndTime,
            ...nextLabFields,
            issueIsCatchAll: lab && (await isCatchAllIssueId(nextLabFields.issueId)),
        });

        if (validationFailure) {
            res.status(400).json({ message: validationFailure.message, field: validationFailure.field });
            return;
        }

        const invoiceFailure = await validateSharedInvoice({
            selfId: id,
            customerId: nextCustomerId,
            ...nextSettlementFields,
        });

        if (invoiceFailure) {
            res.status(400).json({ message: invoiceFailure.message, field: invoiceFailure.field });
            return;
        }

        // Il collegamento si ricontrolla solo se è cambiato qualcosa che lo riguarda: altrimenti
        // correggere una nota su un vecchio intervento fallirebbe perché nel frattempo il
        // contratto è scaduto o è stato annullato.
        const linkChanged =
            nextContractId !== existing.contractId ||
            nextCustomerId !== existing.customerId ||
            nextInterventionDate !== existing.interventionDate ||
            nextType !== existing.type;

        if (nextContractId != null && linkChanged) {
            const [contract] = await getContractById(nextContractId, await getAppTimeZone());
            const linkFailure = validateContractLink(
                { type: nextType, customerId: nextCustomerId, interventionDate: nextInterventionDate },
                contract
            );

            if (linkFailure) {
                res.status(400).json({ message: linkFailure.message, field: linkFailure.field });
                return;
            }
        }

        // Come per il contratto: si ricontrolla solo se è cambiato qualcosa che lo riguarda (dispositivo,
        // cliente o tipo): un laboratorio già salvato con un dispositivo si corregge senza errori.
        if (
            nextCustomerDeviceId !== existing.customerDeviceId ||
            nextCustomerId !== existing.customerId ||
            nextType !== existing.type
        ) {
            const deviceFailure = await validateDeviceLink(nextType, nextCustomerId, nextCustomerDeviceId);

            if (deviceFailure) {
                res.status(400).json({ message: deviceFailure.message, field: deviceFailure.field });
                return;
            }
        }

        const updatedIntervention = await updateInterventionById(
            id,
            {
                ...req.body,
                ...nextSettlementFields,
                ...nextLabFields,
                collaboratorId: nextCollaboratorId,
                customerDeviceId: nextCustomerDeviceId,
                interventionDate: nextInterventionDate,
                description: nextDescription,
                problem: isOnSite ? nextProblem || null : null,
                note: nextNote,
                startTime: isTimed ? nextStartTime : null,
                endTime: isTimed ? nextEndTime : null,
            },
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
