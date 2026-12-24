import type { CreateInterventionSubmitValues } from "@/components/dialogs/create/createInterventionDialog";
import type { EditInterventionSubmitValues } from "@/components/dialogs/edit/editInterventionDialog";
import { createIntervention, updateIntervention, type InterventionCreateInput } from "@/lib/api";
import { resolveCustomerId } from "@/lib/customerLookup";
import {
    interventionStateLabels,
    interventionStateOf,
    stateHasPayment,
    toSettlementSubmitFields,
    validateSettlementFields,
    type InterventionState,
    type SettlementFieldErrors,
} from "@/lib/interventionStates";
import { invalidEuroAmountMessage, parseEuroAmount, wholeEurosOnlyMessage } from "@/lib/euroAmount";
import { isCatchAllIssue } from "@/lib/issues";
import { isAssistanceInterventionType, type InterventionField } from "@/lib/interventions";
import type { InterventionSettlement, InterventionType, PaymentMethod } from "@/types/dtos";

/**
 * I campi dell'intervento come li tiene il modulo (testo, come arrivano dai controlli), comuni ai
 * dialoghi di creazione e modifica. I due dialoghi avevano ciascuno la sua copia di stato,
 * validazione, campi e payload, e ogni modifica andava fatta "nei due dialoghi" (CHANGELOG del
 * 2026-09-15 e 09-16); le copie si erano già allontanate — il suggerimento nella descrizione
 * c'era solo in creazione, e il collaboratore si controllava in due modi diversi.
 */
export type InterventionFormState = {
    type: InterventionType;
    /**
     * Lo stato scelto nel riquadro "Stato": aperto o la chiusura (vedi `InterventionState`). Cambiandolo
     * i valori degli altri campi restano: è il server, al salvataggio, a togliere ciò che lo stato non prevede.
     */
    state: InterventionState;
    description: string;
    problem: string;
    note: string;
    /** Il prezzo, che conta solo con contanti o carta (vedi `stateHasPrice`). */
    price: string;
    /** Come si è pagato: conta con Pagato, Da fatturare e Fatturato. `non_paid` = "con la fattura". */
    paymentMethod: PaymentMethod;
    /** Numero e data della fattura emessa: solo con lo stato Fatturato. La data è YYYY-MM-DD. */
    invoiceNumber: string;
    invoiceDate: string;
    collaboratorId: string;
    /** Il contratto di assistenza scelto (id come testo, come `collaboratorId`); vuoto = nessuno. */
    contractId: string;
    /** Il dispositivo del contratto scelto (id come testo); vuoto = nessuno. Solo se c'è il contratto. */
    customerDeviceId: string;
    interventionDate: string;
    startTime: string;
    endTime: string;
    // --- Il laboratorio (tipo `lab`): restano nel modulo anche cambiando tipo, ma si mandano solo con `lab`. ---
    /** Il dispositivo del catalogo, come testo (è quello che si scrive nel campo) e id (come testo; vuoto = nessuno). */
    device: string;
    deviceId: string;
    /** Il difetto del catalogo, come `device`. */
    issue: string;
    issueId: string;
    password: string;
    /**
     * Alimentatore e backup dati partono a `null` in creazione: nessuna risposta preselezionata, perché un
     * «No» già messo passerebbe per una scelta fatta (come nel vecchio nuovo report). In modifica arrivano dal server.
     */
    charger: boolean | null;
    dataBackup: boolean | null;
    alerted: boolean;
    pickedUp: boolean;
    /** Il tecnico esterno (id come testo, vuoto = nessuno) e il suo prezzo (testo; vuoto = nessun prezzo). */
    technicianId: string;
    technicianPrice: string;
};

/** I campi che solo il laboratorio ha e che possono mostrare un errore. */
export type InterventionLabField = "deviceId" | "issueId" | "charger" | "dataBackup" | "technicianPrice";

export type InterventionFieldErrors = SettlementFieldErrors &
    Partial<Record<"collaboratorId" | InterventionField | InterventionLabField, string>>;

/** Un intervento in laboratorio non ha orari: inizio e fine non esistono (il server li rifiuta). */
export const isLabIntervention = (type: InterventionType) => type === "lab";

/**
 * Un laboratorio con un tecnico esterno e un compenso maggiore di 0: il prezzo dell'intervento può
 * essere 0, perché si incassa solo il lavoro tecnico. Stessa regola del server (`labTechnicianIsPaid`).
 */
export const labTechnicianIsPaid = (
    values: Pick<InterventionFormState, "type" | "technicianId" | "technicianPrice">
) => {
    const technicianPrice = parseEuroAmount(values.technicianPrice);

    return (
        isLabIntervention(values.type) &&
        values.technicianId !== "" &&
        technicianPrice != null &&
        Number.isFinite(technicianPrice) &&
        technicianPrice > 0
    );
};

/**
 * Il collaboratore è facoltativo finché il laboratorio è aperto (si accetta prima di sapere chi ci lavora)
 * e obbligatorio dalla chiusura; per gli altri tipi lo è sempre.
 */
export const isCollaboratorRequired = (values: Pick<InterventionFormState, "type" | "state">) =>
    !isLabIntervention(values.type) || isInterventionClosed(values.state);

export const emptyInterventionFormState = (interventionDate: string): InterventionFormState => ({
    type: "material_delivery",
    state: "open",
    description: "",
    problem: "",
    note: "",
    price: "",
    paymentMethod: "non_paid",
    invoiceNumber: "",
    invoiceDate: "",
    collaboratorId: "",
    contractId: "",
    customerDeviceId: "",
    interventionDate,
    startTime: "",
    endTime: "",
    device: "",
    deviceId: "",
    issue: "",
    issueId: "",
    password: "",
    charger: null,
    dataBackup: null,
    alerted: false,
    pickedUp: false,
    technicianId: "",
    technicianPrice: "",
});

/** L'ordine in cui i campi stanno nel dialogo: decide su quale si posa il focus. */
export const interventionFieldOrder = [
    "collaboratorId",
    "interventionDate",
    "startTime",
    "endTime",
    "deviceId",
    "issueId",
    "problem",
    "description",
    "charger",
    "dataBackup",
    "technicianPrice",
    "paymentMethod",
    "price",
    "invoiceNumber",
    "invoiceDate",
] as const;

/** Con uno stato diverso da Aperto orari e "Assistenza effettuata" sono obbligatori (era `status === "completed"`). */
export const isInterventionClosed = (state: InterventionState) => state !== "open";

/** Dell'intervento salvato (`getIntervention`) serve solo ciò che il modulo mostra. */
type SavedIntervention = {
    type: InterventionType;
    settlement: InterventionSettlement | null;
    description: string | null;
    problem: string | null;
    note: string | null;
    price: number | null;
    paymentMethod: PaymentMethod;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    collaboratorId: number | null;
    contractId: number | null;
    customerDeviceId: number | null;
    interventionDate: string;
    startTime: string | null;
    endTime: string | null;
    deviceId: number | null;
    device: string | null;
    issueId: number | null;
    issue: string | null;
    password: string | null;
    charger: boolean;
    dataBackup: boolean;
    alerted: boolean;
    pickedUp: boolean;
    technicianId: number | null;
    technicianPrice: number | null;
};

/** Il modulo di un intervento salvato, come si apre in modifica. */
export const interventionToFormState = (intervention: SavedIntervention): InterventionFormState => ({
    type: intervention.type,
    state: interventionStateOf(intervention),
    description: intervention.description ?? "",
    problem: intervention.problem ?? "",
    note: intervention.note ?? "",
    price: intervention.price != null ? String(intervention.price) : "",
    paymentMethod: intervention.paymentMethod,
    invoiceNumber: intervention.invoiceNumber ?? "",
    invoiceDate: intervention.invoiceDate ?? "",
    collaboratorId: intervention.collaboratorId != null ? String(intervention.collaboratorId) : "",
    contractId: intervention.contractId != null ? String(intervention.contractId) : "",
    customerDeviceId: intervention.customerDeviceId != null ? String(intervention.customerDeviceId) : "",
    interventionDate: intervention.interventionDate,
    startTime: intervention.startTime?.slice(0, 5) ?? "",
    endTime: intervention.endTime?.slice(0, 5) ?? "",
    device: intervention.device ?? "",
    deviceId: intervention.deviceId != null ? String(intervention.deviceId) : "",
    issue: intervention.issue ?? "",
    issueId: intervention.issueId != null ? String(intervention.issueId) : "",
    password: intervention.password ?? "",
    charger: intervention.charger,
    dataBackup: intervention.dataBackup,
    alerted: intervention.alerted,
    pickedUp: intervention.pickedUp,
    technicianId: intervention.technicianId != null ? String(intervention.technicianId) : "",
    technicianPrice: intervention.technicianPrice != null ? String(intervention.technicianPrice) : "",
});

/**
 * Applica una modifica al modulo tenendo coerenti stato e contratto, che il server vuole accoppiati
 * (con un contratto l'intervento è Aperto o «Completato (contratto)», senza non esiste «contratto»):
 * - collegando un contratto da «Non dovuto» si passa a «contratto» senza chiedere niente; da Aperto
 *   si resta Aperto. Da Pagato/Da fatturare/Fatturato non si arriva qui: il campo contratto chiede
 *   prima conferma (vedi `contractLinkWarning`) e manda lo stato «contract» insieme al contratto;
 * - togliendo il contratto da «contratto» si torna Aperto;
 * - un tipo senza contratto (consegna di materiale) lo toglie, e con lui lo stato;
 * - il laboratorio toglie il dispositivo del cliente (ha quello del catalogo). Il contratto invece
 *   non lo tocca: dalla 0067 il dispositivo è del cliente, non del contratto.
 * Uno `state` esplicito nella modifica ha sempre la precedenza.
 */
export const applyInterventionPatch = <T extends InterventionFormState>(
    values: T,
    patch: Partial<InterventionFormState>
): T => {
    // `T` può avere campi in più (il cliente, nella creazione): passano così come sono.
    const next: T = { ...values, ...patch };

    if (!isAssistanceInterventionType(next.type) && next.contractId !== "") {
        next.contractId = "";
    }

    if (isLabIntervention(next.type) && next.customerDeviceId !== "") {
        next.customerDeviceId = "";
    }

    if (patch.state === undefined) {
        if (values.contractId === "" && next.contractId !== "" && next.state === "not_due") {
            next.state = "contract";
        } else if (values.contractId !== "" && next.contractId === "" && next.state === "contract") {
            next.state = "open";
        }
    }

    return next;
};

/**
 * L'avviso da mostrare scegliendo un contratto per un intervento già chiuso con pagamento o fattura:
 * il collegamento li toglie, quindi prima si chiede conferma. `null` se si può collegare subito.
 */
export const contractLinkWarning = (state: InterventionState) =>
    stateHasPayment(state)
        ? `Questo intervento è chiuso come «${interventionStateLabels[state]}». Collegandolo al contratto pagamento e fattura vengono tolti e diventa «${interventionStateLabels.contract}».`
        : null;

type InterventionValidationError = { field: InterventionField; message: string };

/**
 * Primo errore per i campi comuni ai dialoghi di creazione e modifica (descrizione, data, problema,
 * orari), o `null`. Come `getInterventionValidationError` di `lib/interventions`, ma a obbligare
 * orari e assistenza effettuata è lo stato (qualunque chiusura), non più `status`. Il server
 * riapplica gli stessi controlli: questo serve a dirlo prima, accanto al campo giusto.
 */
const getInterventionValidationError = (values: InterventionFormState): InterventionValidationError | null => {
    const closed = isInterventionClosed(values.state);
    const isAssistance = isAssistanceInterventionType(values.type);

    // Il laboratorio ha le sue regole (`getLabValidationErrors`): niente orari, il problema solo con «Altro».
    if (isLabIntervention(values.type)) {
        return values.interventionDate.trim() === ""
            ? { field: "interventionDate", message: "Seleziona la data dell'intervento" }
            : null;
    }

    if (closed && values.description.trim() === "") {
        return {
            field: "description",
            message:
                values.type === "material_delivery"
                    ? "Indica i materiali da consegnare"
                    : "Indica il tipo di assistenza effettuata",
        };
    }

    if (values.interventionDate.trim() === "") {
        return {
            field: "interventionDate",
            message: isAssistance ? "Seleziona la data dell'intervento" : "Seleziona la data di consegna",
        };
    }

    if (!isAssistance) {
        return null;
    }

    if (values.problem.trim() === "") {
        return { field: "problem", message: "Indica il problema riscontrato" };
    }

    if (closed && (values.startTime.trim() === "" || values.endTime.trim() === "")) {
        return {
            field: values.startTime.trim() === "" ? "startTime" : "endTime",
            message: "Indica l'ora di inizio e di fine assistenza",
        };
    }

    // Vale anche quando non sono obbligatori: se gli orari sono stati indicati, devono
    // avere senso fra loro.
    if (values.startTime !== "" && values.endTime !== "" && values.startTime >= values.endTime) {
        return { field: "endTime", message: "L'ora di fine deve essere successiva all'ora di inizio" };
    }

    return null;
};

/**
 * Tutti gli errori dei campi dell'intervento in un colpo solo, ciascuno accanto al proprio campo.
 * Il cliente, che c'è solo in creazione, lo controlla il suo dialogo.
 */
export const validateInterventionForm = (values: InterventionFormState): InterventionFieldErrors => {
    const errors: InterventionFieldErrors = {};
    const collaboratorId = Number(values.collaboratorId);

    if (
        isCollaboratorRequired(values) &&
        (values.collaboratorId === "" || !Number.isInteger(collaboratorId) || collaboratorId <= 0)
    ) {
        errors.collaboratorId = "Seleziona un collaboratore";
    }

    // Come il server (`validateInterventionRow`): le regole dello stato sono le stesse per ogni tipo di intervento.
    Object.assign(errors, validateSettlementFields(values, { allowZeroPrice: labTechnicianIsPaid(values) }));

    const validationError = getInterventionValidationError(values);

    if (validationError) {
        errors[validationError.field] = validationError.message;
    }

    if (isLabIntervention(values.type)) {
        Object.assign(errors, getLabValidationErrors(values));
    }

    return errors;
};

/**
 * Gli errori dei campi del laboratorio (come il server, `validateInterventionRow`): dispositivo e difetto
 * del catalogo, il problema scritto a mano solo con «Altro», le due risposte Sì/No dell'accettazione, i
 * prezzi (quello dell'intervento resta in ogni stato tranne «Non dovuto», quello del tecnico solo se leggibile).
 */
const getLabValidationErrors = (values: InterventionFormState): InterventionFieldErrors => {
    const errors: InterventionFieldErrors = {};

    if (values.device.trim() === "") {
        errors.deviceId = "Seleziona un dispositivo";
    } else if (values.deviceId === "") {
        errors.deviceId = "Seleziona un dispositivo esistente, oppure creane uno nuovo con il pulsante +";
    }

    if (values.issue.trim() === "") {
        errors.issueId = "Seleziona un difetto";
    } else if (values.issueId === "") {
        errors.issueId = "Seleziona un difetto esistente, oppure creane uno nuovo con il pulsante +";
    }

    if (isCatchAllIssue(values.issue) && values.problem.trim() === "") {
        errors.problem = 'Con il difetto "Altro" va descritto il problema';
    }

    if (values.charger === null) {
        errors.charger = "Seleziona se l'alimentatore è presente";
    }

    if (values.dataBackup === null) {
        errors.dataBackup = "Seleziona se deve essere effettuato il backup dati";
    }

    // Il prezzo si scrive in ogni stato tranne Non dovuto: anche quando è facoltativo un testo illeggibile
    // non deve sparire in silenzio.
    if (values.state !== "not_due" && errors.price == null) {
        const price = parseEuroAmount(values.price);

        if (price != null && !Number.isFinite(price)) {
            errors.price = invalidEuroAmountMessage;
        } else if (price != null && !Number.isInteger(price)) {
            errors.price = wholeEurosOnlyMessage;
        } else if (price != null && price < 0) {
            errors.price = "Il prezzo non può essere negativo";
        }
    }

    if (values.technicianId !== "") {
        const technicianPrice = parseEuroAmount(values.technicianPrice);

        if (technicianPrice != null && !Number.isFinite(technicianPrice)) {
            errors.technicianPrice = invalidEuroAmountMessage;
        } else if (technicianPrice != null && !Number.isInteger(technicianPrice)) {
            errors.technicianPrice = wholeEurosOnlyMessage;
        } else if (technicianPrice != null && technicianPrice < 0) {
            errors.technicianPrice = "Il prezzo del tecnico deve essere maggiore o uguale a zero";
        }
    }

    return errors;
};

/**
 * I campi dell'intervento da consegnare a chi salva, a modulo già validato: problema e orari
 * esistono solo per gli interventi in sede o da remoto.
 */
export const toInterventionSubmitFields = (values: InterventionFormState) => {
    const isLab = isLabIntervention(values.type);
    // Il laboratorio non ha orari; il problema scritto a mano solo con il difetto «Altro».
    const isAssistance = isAssistanceInterventionType(values.type) && !isLab;
    // Il contratto vale per ogni tipo che consuma ore, il laboratorio compreso (pacchetti «Pronti Via»).
    const contractId =
        isAssistanceInterventionType(values.type) && values.contractId !== "" ? Number(values.contractId) : null;
    // «Completato (contratto)» senza contratto non esiste (il server risponde 400): succede solo se il
    // contratto è stato tolto da fuori dal modulo, e allora l'intervento torna aperto.
    const state = values.state === "contract" && contractId == null ? "open" : values.state;

    const settlementFields = toSettlementSubmitFields({ ...values, state });

    return {
        type: values.type,
        // Si manda solo ciò che lo stato prevede (vedi `toSettlementSubmitFields`).
        ...settlementFields,
        // Il prezzo del laboratorio resta in ogni stato tranne «Non dovuto» (come quello dei vecchi report): vuoto = nessuno.
        price: isLab ? (state === "not_due" ? null : parseEuroAmount(values.price)) : settlementFields.price,
        description: values.description.trim() || null,
        problem: isAssistance || (isLab && isCatchAllIssue(values.issue)) ? values.problem.trim() : null,
        note: values.note.trim() || null,
        // Facoltativo solo per il laboratorio aperto: `null` = nessun collaboratore.
        collaboratorId: values.collaboratorId === "" ? null : Number(values.collaboratorId),
        ...toLabSubmitFields(values),
        // La consegna di materiale non consuma mai ore: il contratto non le si applica.
        contractId,
        // Un dispositivo del cliente, con o senza contratto; il laboratorio non ne ha.
        customerDeviceId: !isLab && values.customerDeviceId !== "" ? Number(values.customerDeviceId) : null,
        interventionDate: values.interventionDate,
        startTime: isAssistance ? values.startTime || null : null,
        endTime: isAssistance ? values.endTime || null : null,
    };
};

/**
 * I campi del laboratorio da consegnare a chi salva: il resto dei tipi li ha vuoti (il server li
 * toglierebbe comunque, ma così il payload dice la stessa cosa del modulo salvato). Il prezzo del
 * tecnico c'è solo con un tecnico.
 */
export const toLabSubmitFields = (values: InterventionFormState) => {
    if (!isLabIntervention(values.type)) {
        return {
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
    }

    const technicianId = values.technicianId === "" ? null : Number(values.technicianId);

    return {
        deviceId: values.deviceId === "" ? null : Number(values.deviceId),
        issueId: values.issueId === "" ? null : Number(values.issueId),
        password: values.password.trim() || null,
        dataBackup: values.dataBackup === true,
        charger: values.charger === true,
        alerted: values.alerted,
        pickedUp: values.pickedUp,
        technicianId,
        technicianPrice: technicianId == null ? null : parseEuroAmount(values.technicianPrice),
    };
};

/** Quello che il modulo consegna a chi salva. */
export type InterventionSubmitFields = ReturnType<typeof toInterventionSubmitFields>;

/** I campi del laboratorio come li trasportano i dialoghi (`ReturnType` di `toLabSubmitFields`). */
export type InterventionLabSubmitFields = ReturnType<typeof toLabSubmitFields>;

/** I campi del laboratorio dei valori consegnati dai dialoghi, per il payload (uno per uno: vedi `toInterventionCreatePayload`). */
const pickLabFields = (values: InterventionLabSubmitFields): InterventionLabSubmitFields => ({
    deviceId: values.deviceId,
    issueId: values.issueId,
    password: values.password,
    dataBackup: values.dataBackup,
    charger: values.charger,
    alerted: values.alerted,
    pickedUp: values.pickedUp,
    technicianId: values.technicianId,
    technicianPrice: values.technicianPrice,
});

/**
 * I campi dell'intervento da mandare a `createIntervention`, una volta risolto il cliente.
 *
 * Stava in due copie — la pagina Interventi e la Dashboard, che crea anche dal calendario — e
 * quando è arrivata la nota libera nessuna delle due l'ha passata: il dialogo la raccoglieva e
 * il salvataggio la buttava via senza dirlo: nel payload i campi sono tutti facoltativi, quindi
 * dimenticarne uno non rompe la compilazione. Vale anche per i campi del laboratorio (`pickLabFields`).
 */
export const toInterventionCreatePayload = (
    values: CreateInterventionSubmitValues,
    customerId: number
): InterventionCreateInput => ({
    type: values.type,
    settlement: values.settlement,
    description: values.description,
    problem: values.problem,
    note: values.note,
    price: values.price,
    paymentMethod: values.paymentMethod,
    invoiceNumber: values.invoiceNumber,
    invoiceDate: values.invoiceDate,
    customerId,
    collaboratorId: values.collaboratorId,
    contractId: values.contractId,
    customerDeviceId: values.customerDeviceId,
    interventionDate: values.interventionDate,
    startTime: values.startTime,
    endTime: values.endTime,
    ...pickLabFields(values),
});

/**
 * Crea l'intervento dai valori del dialogo: risolve il cliente dal testo digitato (o dall'id già
 * scelto) e manda il payload: la stessa sequenza stava copiata nella
 * pagina Interventi, nella scheda cliente e nella Dashboard. Il cliente si prende sempre dai
 * valori, anche dalla scheda cliente: lì il dialogo parte da quel cliente, ma lo si può cambiare.
 */
export const submitNewIntervention = async (values: CreateInterventionSubmitValues) =>
    createIntervention(
        toInterventionCreatePayload(values, await resolveCustomerId(values.customerId, values.customer))
    );

/**
 * I campi dell'intervento da mandare a `updateIntervention`. Anche qui le copie erano due, la
 * scheda e l'elenco, e solo la scheda passava la nota: modificandola dall'elenco la modifica
 * andava persa (il PUT è parziale, quindi restava la nota di prima).
 */
export const toInterventionUpdatePayload = (
    values: EditInterventionSubmitValues
): Partial<InterventionCreateInput> => ({
    type: values.type,
    settlement: values.settlement,
    description: values.description,
    problem: values.problem,
    note: values.note,
    price: values.price,
    paymentMethod: values.paymentMethod,
    invoiceNumber: values.invoiceNumber,
    invoiceDate: values.invoiceDate,
    collaboratorId: values.collaboratorId,
    // Assente = invariato: un vecchio intervento il cui contratto è nel frattempo scaduto non deve
    // essere ricontrollato dal server a ogni modifica di altro.
    ...(values.contractId === undefined ? {} : { contractId: values.contractId }),
    ...(values.customerDeviceId === undefined ? {} : { customerDeviceId: values.customerDeviceId }),
    interventionDate: values.interventionDate,
    startTime: values.startTime,
    endTime: values.endTime,
    ...pickLabFields(values),
});

/** Dipendono l'uno dall'altro (il prezzo c'è solo se pagato, la fattura solo se fatturato): vanno insieme. */
const settlementFields = new Set(["settlement", "paymentMethod", "price", "invoiceNumber", "invoiceDate"]);

/**
 * Salva le modifiche di un intervento mandando solo i campi cambiati da quando il modulo è stato
 * aperto (il PUT è parziale). Mandandoli tutti, chi correggeva una nota rimetteva anche lo stato e il
 * prezzo che vedeva all'apertura, e annullava il pagamento segnato nel frattempo da un collega.
 */
export const submitInterventionUpdate = async (values: EditInterventionSubmitValues) => {
    const saved: Record<string, unknown> = values.saved ?? {};
    const payload = Object.entries(toInterventionUpdatePayload(values));
    const isChanged = ([field, value]: [string, unknown]) => !(field in saved) || saved[field] !== value;
    // Con un altro tipo cambiano le regole di quasi tutti i campi: si manda il modulo intero.
    const isTypeChanged = payload.some((entry) => entry[0] === "type" && isChanged(entry));
    const isSettlementChanged = payload.some((entry) => settlementFields.has(entry[0]) && isChanged(entry));
    const changed = Object.fromEntries(
        payload.filter(
            (entry) => isTypeChanged || (isSettlementChanged && settlementFields.has(entry[0])) || isChanged(entry)
        )
    );

    if (Object.keys(changed).length > 0) {
        await updateIntervention(values.interventionId, changed);
    }
};
