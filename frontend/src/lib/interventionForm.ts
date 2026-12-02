import type { CreateInterventionSubmitValues } from "@/components/dialogs/create/createInterventionDialog";
import type { EditInterventionSubmitValues } from "@/components/dialogs/edit/editInterventionDialog";
import { createIntervention, type InterventionCreateInput } from "@/lib/api";
import { resolveCustomerId } from "@/lib/customerLookup";
import { invalidEuroAmountMessage, parseEuroAmount } from "@/lib/euroAmount";
import {
    getInterventionValidationError,
    isAssistanceInterventionType,
    type InterventionField,
} from "@/lib/interventions";
import type { InterventionStatus, InterventionType, PaymentMethod } from "@/types/dtos";

/**
 * I campi dell'intervento come li tiene il modulo (testo, come arrivano dai controlli), comuni ai
 * dialoghi di creazione e modifica. I due dialoghi avevano ciascuno la sua copia di stato,
 * validazione, campi e payload, e ogni modifica andava fatta "nei due dialoghi" (CHANGELOG del
 * 2026-09-15 e 09-16); le copie si erano già allontanate — il suggerimento nella descrizione
 * c'era solo in creazione, e il collaboratore si controllava in due modi diversi.
 */
export type InterventionFormState = {
    type: InterventionType;
    status: InterventionStatus;
    description: string;
    problem: string;
    note: string;
    price: string;
    /** Pagato sul posto; con `toInvoice` forma la chiusura scelta in `SettlementSelector`. */
    paymentMethod: PaymentMethod;
    toInvoice: boolean;
    /** Fattura già emessa: si può segnare solo con `toInvoice`. */
    invoiced: boolean;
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
    Record<"collaboratorId" | "price" | "invoiced" | InterventionField, string>
>;

export const emptyInterventionFormState = (interventionDate: string): InterventionFormState => ({
    type: "material_delivery",
    status: "scheduled",
    description: "",
    problem: "",
    note: "",
    price: "",
    paymentMethod: "non_paid",
    toInvoice: false,
    invoiced: false,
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
    "price",
    "invoiced",
] as const;

/** Il messaggio del campo "Fatturato" quando è segnato ma l'intervento non è da fatturare. */
const invoicedWithoutToInvoiceMessage = "Togli prima «Fatturato»: un intervento fatturato deve restare da fatturare.";

/** Il prezzo è facoltativo: vuoto vale "nessun prezzo" (`null`), un testo illeggibile `NaN`. */
const parsePrice = parseEuroAmount;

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

    const price = parsePrice(values.price);

    // Un prezzo illeggibile ha il suo messaggio: prima "12,50" in un campo numerico arrivava
    // vuoto e si salvava come nessun prezzo, senza che nessuno se ne accorgesse.
    if (price != null && !Number.isFinite(price)) {
        errors.price = invalidEuroAmountMessage;
    } else if (price != null && price < 0) {
        errors.price = "Il prezzo deve essere maggiore o uguale a zero";
    }

    // Come il 400 del server: fatturato presuppone da fatturare. Niente correzione in silenzio:
    // va tolto "Fatturato" prima di togliere "Da fatturare".
    if (values.invoiced && !values.toInvoice) {
        errors.invoiced = invoicedWithoutToInvoiceMessage;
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

    return {
        type: values.type,
        status: values.status,
        description: values.description.trim() || null,
        problem: isAssistance ? values.problem.trim() : null,
        note: values.note.trim() || null,
        price: parsePrice(values.price),
        paymentMethod: values.paymentMethod,
        toInvoice: values.toInvoice,
        invoiced: values.invoiced,
        collaboratorId: Number(values.collaboratorId),
        // La consegna di materiale non consuma mai ore: il contratto non le si applica.
        contractId: isAssistance && values.contractId !== "" ? Number(values.contractId) : null,
        // Il dispositivo è uno di quelli del contratto: senza contratto non c'è.
        customerDeviceId:
            isAssistance && values.contractId !== "" && values.customerDeviceId !== ""
                ? Number(values.customerDeviceId)
                : null,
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
    status: values.status,
    description: values.description,
    problem: values.problem,
    note: values.note,
    price: values.price,
    paymentMethod: values.paymentMethod,
    toInvoice: values.toInvoice,
    invoiced: values.invoiced,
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
    status: values.status,
    description: values.description,
    problem: values.problem,
    note: values.note,
    price: values.price,
    paymentMethod: values.paymentMethod,
    toInvoice: values.toInvoice,
    invoiced: values.invoiced,
    collaboratorId: values.collaboratorId,
    // Assente = invariato: un vecchio intervento il cui contratto è nel frattempo scaduto non deve
    // essere ricontrollato dal server a ogni modifica di altro.
    ...(values.contractId === undefined ? {} : { contractId: values.contractId }),
    ...(values.customerDeviceId === undefined ? {} : { customerDeviceId: values.customerDeviceId }),
    interventionDate: values.interventionDate,
    startTime: values.startTime,
    endTime: values.endTime,
});
