import type { CreateInterventionSubmitValues } from "@/components/dialogs/create/createInterventionDialog";
import type { EditInterventionSubmitValues } from "@/components/dialogs/edit/editInterventionDialog";
import { createIntervention, type InterventionCreateInput } from "@/lib/api";
import { resolveCustomerId } from "@/lib/customerLookup";
import { invalidEuroAmountMessage, parseEuroAmount } from "@/lib/euroAmount";
import {
    interventionStateLabels,
    interventionStateOf,
    settlementOfState,
    stateHasPayment,
    stateHasPrice,
    type InterventionState,
} from "@/lib/interventionStates";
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
};

export type InterventionFieldErrors = Partial<
    Record<"collaboratorId" | "price" | "paymentMethod" | "invoiceNumber" | "invoiceDate" | InterventionField, string>
>;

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
});

/** L'ordine in cui i campi stanno nel dialogo: decide su quale si posa il focus. */
export const interventionFieldOrder = [
    "collaboratorId",
    "interventionDate",
    "startTime",
    "endTime",
    "problem",
    "description",
    "paymentMethod",
    "price",
    "invoiceNumber",
    "invoiceDate",
] as const;

/** Il prezzo: vuoto vale "nessun prezzo" (`null`), un testo illeggibile `NaN`. */
const parsePrice = parseEuroAmount;

/** Il numero di fattura massimo accettato dal server (`invoiceNumber` in `routes/interventions.ts`). */
export const invoiceNumberMaxLength = 30;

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
    collaboratorId: number;
    contractId: number | null;
    customerDeviceId: number | null;
    interventionDate: string;
    startTime: string | null;
    endTime: string | null;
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
    collaboratorId: String(intervention.collaboratorId),
    contractId: intervention.contractId != null ? String(intervention.contractId) : "",
    customerDeviceId: intervention.customerDeviceId != null ? String(intervention.customerDeviceId) : "",
    interventionDate: intervention.interventionDate,
    startTime: intervention.startTime?.slice(0, 5) ?? "",
    endTime: intervention.endTime?.slice(0, 5) ?? "",
});

/**
 * Applica una modifica al modulo tenendo coerenti stato e contratto, che il server vuole accoppiati
 * (con un contratto l'intervento è Aperto o «Completato (contratto)», senza non esiste «contratto»):
 * - collegando un contratto da «Non dovuto» si passa a «contratto» senza chiedere niente; da Aperto
 *   si resta Aperto. Da Pagato/Da fatturare/Fatturato non si arriva qui: il campo contratto chiede
 *   prima conferma (vedi `contractLinkWarning`) e manda lo stato «contract» insieme al contratto;
 * - togliendo il contratto da «contratto» si torna Aperto;
 * - un tipo senza contratto (consegna di materiale) lo toglie, e con lui lo stato.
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

    if (values.collaboratorId === "" || !Number.isInteger(collaboratorId) || collaboratorId <= 0) {
        errors.collaboratorId = "Seleziona un collaboratore";
    }

    const { state, paymentMethod } = values;

    // Come il server (`validateInterventionRow`): uno stato con pagamento chiede come si è pagato, e
    // con contanti o carta il prezzo, maggiore di zero. Il prezzo di un intervento senza prezzo
    // non si controlla: il server lo toglie.
    if (state === "paid" && paymentMethod === "non_paid") {
        errors.paymentMethod = "Indica se è stato pagato in contanti o con carta";
    }

    if (stateHasPrice(state, paymentMethod)) {
        const price = parsePrice(values.price);

        // Un prezzo illeggibile ha il suo messaggio: prima "12,50" in un campo numerico arrivava
        // vuoto e si salvava come nessun prezzo, senza che nessuno se ne accorgesse.
        if (price != null && !Number.isFinite(price)) {
            errors.price = invalidEuroAmountMessage;
        } else if (price == null || price <= 0) {
            errors.price = "Se il pagamento è in contanti o con carta, il prezzo deve essere maggiore di 0";
        }
    }

    if (state === "invoiced") {
        if (values.invoiceNumber.trim() === "") {
            errors.invoiceNumber = "Il numero della fattura è obbligatorio";
        } else if (values.invoiceNumber.trim().length > invoiceNumberMaxLength) {
            errors.invoiceNumber = `Il numero della fattura può avere al massimo ${invoiceNumberMaxLength} caratteri`;
        }

        if (values.invoiceDate.trim() === "") {
            errors.invoiceDate = "La data della fattura è obbligatoria";
        }
    }

    const validationError = getInterventionValidationError(values);

    if (validationError) {
        errors[validationError.field] = validationError.message;
    }

    return errors;
};

/**
 * I campi dell'intervento da consegnare a chi salva, a modulo già validato: problema e orari
 * esistono solo per gli interventi in sede o da remoto.
 */
export const toInterventionSubmitFields = (values: InterventionFormState) => {
    const isAssistance = isAssistanceInterventionType(values.type);
    const contractId = isAssistance && values.contractId !== "" ? Number(values.contractId) : null;
    // «Completato (contratto)» senza contratto non esiste (il server risponde 400): succede solo se il
    // contratto è stato tolto da fuori dal modulo, e allora l'intervento torna aperto.
    const state = values.state === "contract" && contractId == null ? "open" : values.state;
    const hasPayment = stateHasPayment(state);

    return {
        type: values.type,
        settlement: settlementOfState(state),
        description: values.description.trim() || null,
        problem: isAssistance ? values.problem.trim() : null,
        note: values.note.trim() || null,
        // Si manda solo ciò che lo stato prevede: il server lo toglierebbe comunque, ma così il
        // payload dice la stessa cosa del modulo salvato.
        price: stateHasPrice(state, values.paymentMethod) ? parsePrice(values.price) : null,
        paymentMethod: hasPayment ? values.paymentMethod : ("non_paid" as PaymentMethod),
        invoiceNumber: state === "invoiced" ? values.invoiceNumber.trim() || null : null,
        invoiceDate: state === "invoiced" ? values.invoiceDate || null : null,
        collaboratorId: Number(values.collaboratorId),
        // La consegna di materiale non consuma mai ore: il contratto non le si applica.
        contractId,
        // Il dispositivo è uno di quelli del contratto: senza contratto non c'è.
        customerDeviceId: contractId != null && values.customerDeviceId !== "" ? Number(values.customerDeviceId) : null,
        interventionDate: values.interventionDate,
        startTime: isAssistance ? values.startTime || null : null,
        endTime: isAssistance ? values.endTime || null : null,
    };
};

/**
 * I campi dell'intervento da mandare a `createIntervention`, una volta risolto il cliente.
 *
 * Stava in due copie — la pagina Interventi e la Dashboard, che crea anche dal calendario — e
 * quando è arrivata la nota libera nessuna delle due l'ha passata: il dialogo la raccoglieva e
 * il salvataggio la buttava via senza dirlo. È lo stesso difetto che `toReportUpdatePayload`
 * racconta per i report, e la stessa cura: nel payload i campi sono tutti facoltativi, quindi
 * dimenticarne uno non rompe la compilazione.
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
});

/**
 * Crea l'intervento dai valori del dialogo: risolve il cliente dal testo digitato (o dall'id già
 * scelto) e manda il payload. Come `submitNewReport`: la stessa sequenza stava copiata nella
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
});
