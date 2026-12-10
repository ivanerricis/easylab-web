import type { CreateReportSubmitValues } from "@/components/dialogs/create/createReportDialog";
import type { EditReportSubmitValues } from "@/components/dialogs/edit/editReportDialog";
import { createReport, listDevices, listIssues, type ReportCreateInput } from "@/lib/api";
import { resolveCustomerId } from "@/lib/customerLookup";
import { invalidEuroAmountMessage, parseEuroAmount } from "@/lib/euroAmount";
import {
    toSettlementSubmitFields,
    validateSettlementFields,
    type SettlementFieldErrors,
    type SettlementFormValues,
} from "@/lib/interventionStates";
import { trimOrNull } from "@/lib/utils";
import type { ReportSettlement } from "@/types/dtos";

export type ResolvedReportReferences = {
    customerId: number;
    deviceId: number;
    issueId: number;
    issueDescription: string | null;
};

/**
 * Traduce quello che il dialogo consegna negli id che l'API richiede.
 *
 * Nel caso normale non fa nessuna richiesta: il dialogo ha già risolto gli id dai cataloghi
 * che ha caricato all'apertura. Le liste qui sotto servono solo quando un id manca, cioè
 * quando il testo digitato non corrisponde a nessuna voce.
 *
 * I tre campi si comportano allo stesso modo: se quello che c'è scritto non esiste in
 * catalogo, il salvataggio si ferma e lo dice. Il difetto faceva eccezione — da una pagina
 * creava la voce da solo, dall'altra ripiegava su "Altro" — e quella differenza non l'aveva
 * decisa nessuno: era nata da due copie della stessa funzione che si erano allontanate.
 * Adesso le voci di catalogo si creano solo di proposito, col pulsante "+" accanto al campo.
 */
export const resolveReportReferences = async (values: CreateReportSubmitValues): Promise<ResolvedReportReferences> => {
    // Il cliente si cerca sul server, non dentro l'elenco intero: vedi `findCustomerByText`.
    const customerId = await resolveCustomerId(values.customerId, values.customer);
    let deviceId = values.deviceId;
    let issueId = values.issueId;

    if (deviceId == null) {
        const devices = await listDevices();
        const selectedDevice = devices.find(
            (device) => device.name.toLowerCase() === values.deviceType.trim().toLowerCase()
        );

        if (!selectedDevice) {
            throw new Error("Seleziona una tipologia dispositivo esistente o creane una nuova.");
        }

        deviceId = selectedDevice.id;
    }

    if (issueId == null) {
        const issues = await listIssues();
        const selectedIssue = issues.find(
            (issue) => issue.description.toLowerCase() === values.issue.trim().toLowerCase()
        );

        if (!selectedIssue) {
            throw new Error("Seleziona un difetto esistente o creane uno nuovo.");
        }

        issueId = selectedIssue.id;
    }

    return { customerId, deviceId, issueId, issueDescription: values.issueDescription };
};

/**
 * I campi del report da mandare a `createReport`, una volta risolti i riferimenti. Stava in tre
 * copie — l'elenco report, la scheda cliente e la Dashboard — come la sua gemella
 * `toInterventionCreatePayload`, con lo stesso rischio: nel payload i campi sono facoltativi, e
 * una copia che dimentica un campo lo perde senza che niente se ne accorga.
 */
const toReportCreatePayload = (
    values: CreateReportSubmitValues,
    references: ResolvedReportReferences
): ReportCreateInput => ({
    deviceId: references.deviceId,
    issueId: references.issueId,
    customerId: references.customerId,
    note: trimOrNull(values.notes),
    password: trimOrNull(values.password),
    issueDescription: references.issueDescription,
    dataBackup: values.dataBackup,
    charger: values.charger,
});

/**
 * Crea il report dai valori del dialogo: risolve i riferimenti e manda il payload. Le tre
 * pagine che creano un report (elenco, scheda cliente, Dashboard) ripetevano questa stessa riga
 * in copia; qui resta una sola strada fra il dialogo e l'API. Niente try/catch: l'errore lo
 * mostra il dialogo, che resta aperto.
 */
export const submitNewReport = async (values: CreateReportSubmitValues) =>
    createReport(toReportCreatePayload(values, await resolveReportReferences(values)));

/**
 * I campi del report da mandare a `updateReport`, tecnico esterno compreso.
 *
 * Le tre pagine da cui si modifica un report — la scheda, l'elenco e la scheda tecnico —
 * costruivano questo stesso oggetto in tre copie identiche: aggiungere un campo voleva dire
 * ricordarsi di tre punti, e dimenticarne uno non rompeva la compilazione, perché nel
 * payload sono tutti facoltativi. Il tecnico ci è entrato il 2026-09-18: prima ogni pagina lo
 * riconciliava da sé con due o tre richieste separate dopo quella del report.
 */
export const toReportUpdatePayload = (values: EditReportSubmitValues) => ({
    customerId: values.customerId,
    deviceId: values.deviceId,
    issueId: values.issueId,
    collaboratorId: values.collaboratorId,
    issueDescription: values.issueDescription,
    serviceDescription: values.serviceDescription,
    note: values.note,
    password: values.password,
    dataBackup: values.dataBackup,
    charger: values.charger,
    alerted: values.alerted,
    pickedUp: values.pickedUp,
    settlement: values.settlement,
    paymentMethod: values.paymentMethod,
    price: values.internalPrice,
    invoiceNumber: values.invoiceNumber,
    invoiceDate: values.invoiceDate,
    technicianId: values.technicianId,
    technicianPrice: values.technicianId == null ? 0 : values.technicianPrice,
});

/** Il modulo del report che dipende dallo stato: i campi di chiusura più il collaboratore (id come testo, "none" = nessuno). */
export type ReportSettlementFormValues = SettlementFormValues & { collaboratorId: string };

export type ReportSettlementErrors = SettlementFieldErrors & { collaboratorId?: string };

/**
 * Gli errori dei campi di stato del report, uguali a quelli di `validateInterventionForm` e del
 * server: pagamento, prezzo maggiore di zero con contanti o carta, numero e data con Fatturato; in
 * più il collaboratore, obbligatorio appena il report non è più aperto (un report chiuso senza
 * collaboratore non dice chi l'ha lavorato).
 */
export const validateReportSettlement = (values: ReportSettlementFormValues): ReportSettlementErrors => {
    const errors: ReportSettlementErrors = validateSettlementFields(values);

    // Il prezzo interno si scrive in ogni stato tranne Non dovuto: anche quando è facoltativo (aperto,
    // con la fattura) un testo illeggibile non deve sparire in silenzio.
    if (values.state !== "not_due" && errors.price == null) {
        const price = parseEuroAmount(values.price);

        if (price != null && !Number.isFinite(price)) {
            errors.price = invalidEuroAmountMessage;
        } else if (price != null && price < 0) {
            errors.price = "Il prezzo non può essere negativo";
        }
    }

    if (values.state !== "open" && (values.collaboratorId === "" || values.collaboratorId === "none")) {
        errors.collaboratorId = "Per chiudere un report è necessario selezionare un collaboratore";
    }

    return errors;
};

/**
 * I campi di chiusura da consegnare a chi salva, a modulo validato: solo ciò che lo stato prevede,
 * il resto è ripulito (i valori restano nel modulo finché non si salva, così un ripensamento non li
 * fa perdere). Il prezzo di un report senza prezzo è 0.
 */
export const toReportSettlementFields = (values: SettlementFormValues) => {
    const submit = toSettlementSubmitFields(values);
    // Il prezzo interno resta in ogni stato (conta nel fatturato del mese, e spesso si scrive prima di
    // chiudere); solo Non dovuto lo azzera. Vuoto vale 0.
    const internalPrice = values.state === "not_due" ? 0 : (parseEuroAmount(values.price) ?? 0);

    // Il selettore del report offre solo `reportStates`: "contratto" non può arrivare fin qui.
    return {
        settlement: submit.settlement as ReportSettlement | null,
        paymentMethod: submit.paymentMethod,
        invoiceNumber: submit.invoiceNumber,
        invoiceDate: submit.invoiceDate,
        internalPrice,
    };
};
