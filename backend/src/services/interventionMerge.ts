import type { getInterventionById } from "../db/queries/intervention";
import type { InterventionSettlement, InterventionType, PaymentMethod } from "../db/schema";
import { onSiteInterventionTypes, settlementFields, timedInterventionTypes } from "./interventionRules";

type ExistingIntervention = Awaited<ReturnType<typeof getInterventionById>>[number];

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

/** I campi del corpo di un intervento, già controllati dallo schema della rotta. */
type InterventionInput = {
    type: InterventionType;
    customerId: number;
    description?: string | null;
    problem?: string | null;
    note?: string | null;
    price?: number | null;
    paymentMethod?: PaymentMethod;
    settlement?: InterventionSettlement | null;
    invoiceNumber?: string | null;
    invoiceDate?: string | null;
    collaboratorId?: number | null;
    contractId?: number | null;
    customerDeviceId?: number | null;
    interventionDate?: string | null;
    startTime?: string | null;
    endTime?: string | null;
} & Partial<LabFields>;

/** La riga di un intervento nuovo, dal corpo della richiesta. */
export const newInterventionRow = (body: InterventionInput) => {
    const isOnSite = onSiteInterventionTypes.has(body.type);
    const isTimed = timedInterventionTypes.has(body.type);
    const lab = body.type === "lab";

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
              deviceId: body.deviceId ?? null,
              issueId: body.issueId ?? null,
              password: body.password || null,
              dataBackup: body.dataBackup ?? false,
              charger: body.charger ?? false,
              alerted: body.alerted ?? false,
              pickedUp: body.pickedUp ?? false,
              technicianId: body.technicianId ?? null,
              technicianPrice: body.technicianPrice ?? null,
          }
        : emptyLabFields;

    return {
        type: body.type,
        // Stringa vuota e campo assente sono la stessa cosa: "non ancora compilato" si
        // scrive NULL, come per `problem`.
        description: body.description || null,
        problem: isOnSite ? body.problem || null : null,
        note: body.note || null,
        ...settlementFields({
            type: body.type,
            settlement: body.settlement ?? null,
            paymentMethod: body.paymentMethod ?? "non_paid",
            price: body.price ?? null,
            invoiceNumber: body.invoiceNumber ?? null,
            invoiceDate: body.invoiceDate ?? null,
        }),
        customerId: body.customerId,
        collaboratorId: body.collaboratorId ?? null,
        contractId: body.contractId ?? null,
        customerDeviceId: body.customerDeviceId ?? null,
        interventionDate: body.interventionDate ?? null,
        // Il laboratorio non ha orari: se arrivano, la validazione li rifiuta.
        startTime: isTimed || lab ? (body.startTime ?? null) : null,
        endTime: isTimed || lab ? (body.endTime ?? null) : null,
        ...labFields,
    };
};

/**
 * La riga risultante di una modifica: il corpo parziale unito alla riga esistente. È quella su cui
 * si applicano le regole di dominio; `toInterventionUpdate` la riduce a ciò che si scrive.
 */
export const mergeIntervention = (existing: ExistingIntervention, body: Partial<InterventionInput>) => {
    const nextType = body.type ?? existing.type;
    const lab = nextType === "lab";
    const nextInterventionDate =
        "interventionDate" in body ? (body.interventionDate ?? null) : existing.interventionDate;
    // Il laboratorio non ha orari: passando a «laboratorio» quelli esistenti si azzerano, e se il
    // corpo ne manda di nuovi la validazione li rifiuta.
    const nextStartTime = "startTime" in body ? (body.startTime ?? null) : lab ? null : existing.startTime;
    const nextEndTime = "endTime" in body ? (body.endTime ?? null) : lab ? null : existing.endTime;
    const nextProblem = "problem" in body ? (body.problem ?? null) : existing.problem;
    const nextSettlementFields = settlementFields({
        type: nextType,
        settlement: "settlement" in body ? (body.settlement ?? null) : existing.settlement,
        paymentMethod: body.paymentMethod ?? existing.paymentMethod,
        price: "price" in body ? (body.price ?? null) : existing.price,
        invoiceNumber: "invoiceNumber" in body ? (body.invoiceNumber ?? null) : existing.invoiceNumber,
        invoiceDate: "invoiceDate" in body ? (body.invoiceDate ?? null) : existing.invoiceDate,
    });
    const nextDescription = "description" in body ? body.description || null : existing.description;
    const nextNote = "note" in body ? body.note || null : existing.note;
    const nextContractId = "contractId" in body ? (body.contractId ?? null) : existing.contractId;
    const nextCustomerId = body.customerId ?? existing.customerId;
    const nextCollaboratorId = "collaboratorId" in body ? (body.collaboratorId ?? null) : existing.collaboratorId;
    const nextCustomerDeviceId =
        "customerDeviceId" in body ? (body.customerDeviceId ?? null) : (existing.customerDeviceId ?? null);
    // I campi del laboratorio: il corpo o la riga esistente; su un altro tipo si azzerano, anche
    // quando un laboratorio cambia tipo.
    const nextLabFields: LabFields = lab
        ? {
              deviceId: "deviceId" in body ? (body.deviceId ?? null) : existing.deviceId,
              issueId: "issueId" in body ? (body.issueId ?? null) : existing.issueId,
              password: "password" in body ? body.password || null : existing.password,
              dataBackup: body.dataBackup ?? existing.dataBackup,
              charger: body.charger ?? existing.charger,
              alerted: body.alerted ?? existing.alerted,
              pickedUp: body.pickedUp ?? existing.pickedUp,
              technicianId: "technicianId" in body ? (body.technicianId ?? null) : existing.technicianId,
              technicianPrice: "technicianPrice" in body ? (body.technicianPrice ?? null) : existing.technicianPrice,
          }
        : emptyLabFields;

    return {
        type: nextType,
        customerId: nextCustomerId,
        ...nextSettlementFields,
        contractId: nextContractId,
        collaboratorId: nextCollaboratorId,
        customerDeviceId: nextCustomerDeviceId,
        interventionDate: nextInterventionDate,
        description: nextDescription,
        problem: nextProblem,
        note: nextNote,
        startTime: nextStartTime,
        endTime: nextEndTime,
        ...nextLabFields,
    };
};

/**
 * I campi ricavati da scrivere: ciò che il tipo non prevede (problema, orari) si toglie qui, dopo i
 * controlli. Tipo, cliente e contratto si scrivono solo se sono nel corpo.
 */
export const toInterventionUpdate = ({
    type,
    customerId: _customerId,
    contractId: _contractId,
    ...row
}: ReturnType<typeof mergeIntervention>) => ({
    ...row,
    problem: onSiteInterventionTypes.has(type) ? row.problem || null : null,
    startTime: timedInterventionTypes.has(type) ? row.startTime : null,
    endTime: timedInterventionTypes.has(type) ? row.endTime : null,
});
