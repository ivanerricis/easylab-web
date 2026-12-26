import { findCustomerDeviceIdsOfCustomer } from "../db/queries/customerDevice";
import { getIssueById } from "../db/queries/issue";
import type { InterventionSettlement, InterventionStatus, InterventionType, PaymentMethod } from "../db/schema";
import { consumingInterventionTypes } from "./assistanceHours";
import { resolvePackage, type AssistancePackageRow } from "./assistancePackages";
import { isCatchAllIssueDescription } from "./issueCatalog";

// Il problema riscontrato c'è per i tre tipi che lo prevedono; gli orari solo per i due in sede o da
// remoto: il laboratorio (0066) non ha orari, la sua ricevuta porta solo la data.
export const onSiteInterventionTypes = new Set<InterventionType>(["customer_site", "remote", "lab"]);
export const timedInterventionTypes = new Set<InterventionType>(["customer_site", "remote"]);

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

export const validateInterventionRow = (row: InterventionValidationRow): InterventionValidationFailure | null => {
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
export const settlementFields = (row: {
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
export const validateContractLink = (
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
export const validateDeviceLink = async (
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

/** Il difetto scelto è «Altro»? Lo dice il catalogo; un id inesistente lo scopre poi la chiave esterna. */
export const isCatchAllIssueId = async (issueId: number | null | undefined) => {
    if (issueId == null) {
        return false;
    }

    const [issue] = await getIssueById(issueId);

    return issue != null && isCatchAllIssueDescription(issue.description);
};
