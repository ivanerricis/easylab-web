import type { InterventionDto, InterventionStatus, InterventionType } from "@/types/dtos";
import { interventionStateColorKeys, interventionStateLabels, interventionStateOf } from "@/lib/interventionStates";
import { formatDateISO, formatYesNo } from "@/lib/utils";
import type { StatusKey } from "@/lib/statusColors";

export const interventionTypeOptions: { value: InterventionType; label: string }[] = [
    { value: "material_delivery", label: "Consegna materiale" },
    { value: "customer_site", label: "Intervento in sede" },
    { value: "remote", label: "Intervento da remoto" },
    { value: "lab", label: "Intervento in laboratorio" },
];

export const interventionStatusOptions: { value: InterventionStatus; label: string }[] = [
    { value: "scheduled", label: "Aperto" },
    { value: "completed", label: "Completato" },
];

/**
 * Prima i valori di tipo e stato erano in italiano (`intervento_sede`, `in_lavorazione`...) e
 * finivano anche nell'indirizzo della lista (`?status=programmato`). I link salvati o mandati
 * ai colleghi prima del cambio devono continuare a funzionare: questi valori vecchi vengono
 * letti come i corrispondenti nuovi. Qualsiasi altro valore passa invariato.
 *
 * Lo stato "in lavorazione" non esiste più (migration 0050): chi aveva un link con
 * `in_lavorazione` o `in_progress` vede gli aperti, dove sono finiti quegli interventi. Dalla 0054
 * il filtro "Stato" della lista parla di aperto / chiusura (`open`, `paid`...): `scheduled` e
 * `programmato` (i vecchi "programmati") diventano `open`; `completed` resta valido per il server.
 */
const legacyInterventionValues: Record<string, string> = {
    consegna_materiale: "material_delivery",
    intervento_sede: "customer_site",
    intervento_remoto: "remote",
    programmato: "open",
    in_lavorazione: "open",
    in_progress: "open",
    scheduled: "open",
    completato: "completed",
};

export const fromLegacyInterventionValue = (value: string | null) =>
    value != null && Object.hasOwn(legacyInterventionValues, value) ? legacyInterventionValues[value] : value;

/**
 * Colore della riga di un intervento: lo legge `index.css` da `data-status-color`, insieme
 * all'intensità scelta in Impostazioni > Tema. Dalla 0054 è il colore dello stato (aperto, pagato,
 * da fatturare, fatturato, non dovuto, contratto), uno a uno: vedi `interventionStates.ts`.
 *
 * Sta qui e non accanto alla tabella perché le liste che mostrano interventi sono più di una
 * (elenco, cliente, contratto, collaboratore, calendario).
 * La legenda (`statusLegends.ts`) deve elencare tutti i colori che restituisce.
 */
export const getInterventionRowColor = (row: Pick<InterventionDto, "settlement">): StatusKey =>
    interventionStateColorKeys[interventionStateOf(row)];

/**
 * Lo stato nel badge delle schede su mobile: dice cosa significa il colore della riga, che su
 * telefono non ha la legenda accanto. Le schede sono strette, quindi il contratto è solo "Contratto".
 */
export const formatInterventionCardStatus = (row: Pick<InterventionDto, "settlement">) =>
    row.settlement === "contract" ? "Contratto" : interventionStateLabels[interventionStateOf(row)];

/** Lo stato per esteso (dettaglio, ricerca, notifiche): "Aperto", "Pagato", ..., "Completato (contratto)". */
export const formatInterventionState = (row: Pick<InterventionDto, "settlement">) =>
    interventionStateLabels[interventionStateOf(row)];

export const formatInterventionType = (value: InterventionType) =>
    interventionTypeOptions.find((option) => option.value === value)?.label ?? value;

export const formatInterventionStatus = (value: InterventionStatus) =>
    interventionStatusOptions.find((option) => option.value === value)?.label ?? value;

/**
 * Un intervento di assistenza, in sede, da remoto o in laboratorio, contrapposto alla consegna di materiale: è
 * l'assistenza ad avere orari e un problema da descrivere (anche quella in laboratorio, `lab`). Si chiamava `isOnSiteInterventionType`,
 * ma valeva anche per gli interventi da remoto e il nome faceva pensare a un errore.
 */
export const isAssistanceInterventionType = (value: InterventionType) =>
    value === "customer_site" || value === "remote" || value === "lab";

export const interventionDescriptionLabel = (value: InterventionType) =>
    value === "material_delivery" ? "Materiali da consegnare/consegnati" : "Assistenza effettuata";

/**
 * Orari e assistenza effettuata sono i dati del lavoro svolto: nascono mentre lo si fa e si
 * completano alla fine, quindi sono obbligatori solo a intervento "completed". Prima lo
 * diventavano già a "in lavorazione", e chi apriva il lavoro doveva inventarsi un orario di
 * fine e una descrizione di ciò che non aveva ancora fatto. A "completed" restano
 * obbligatori: un intervento chiuso deve dire cosa è stato fatto e quando.
 *
 * Il problema riscontrato non segue questa regola: è noto fin dalla chiamata del cliente ed è
 * il motivo per cui l'intervento viene programmato.
 */
export const isCompletedInterventionStatus = (value: InterventionStatus) => value === "completed";

type InterventionFormValues = {
    type: InterventionType;
    status: InterventionStatus;
    description: string;
    interventionDate: string;
    problem: string;
    startTime: string;
    endTime: string;
};

/** I campi dell'intervento che possono risultare invalidi, cioè avere un errore accanto. */
export type InterventionField = "description" | "interventionDate" | "problem" | "startTime" | "endTime";

type InterventionValidationError = {
    /** Su quale campo va mostrato il messaggio. */
    field: InterventionField;
    message: string;
};

/**
 * Primo errore per i campi comuni ai dialoghi di creazione e modifica, o `null` se sono
 * validi. Vive qui perché le due finestre applicavano la stessa regola ciascuna per conto
 * proprio, ed è comportamento: due copie sono due occasioni perché una cambi da sola.
 * Il server riapplica gli stessi controlli, questo serve a dirlo prima e in italiano.
 *
 * Restituisce il campo insieme al messaggio: prima tornava solo la stringa, che i dialoghi
 * potevano soltanto mostrare in un toast — un avviso staccato dal campo che lo riguardava, su
 * un form da dieci campi in cui "Indica il problema riscontrato" non dice dove sia il
 * problema. Con il campo, lo stesso messaggio va sotto il controllo giusto e il focus può
 * andarci sopra.
 */
export const getInterventionValidationError = (values: InterventionFormValues): InterventionValidationError | null => {
    const completed = isCompletedInterventionStatus(values.status);
    const isAssistance = isAssistanceInterventionType(values.type);

    if (completed && values.description.trim() === "") {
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

    if (completed && (values.startTime.trim() === "" || values.endTime.trim() === "")) {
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

export const interventionDateLabel = (value: InterventionType) =>
    value === "material_delivery" ? "Data consegna" : "Data intervento";

export const formatInterventionTime = (value: string | null) => (value ? value.slice(0, 5) : "-");

export const formatToInvoiceStatus = formatYesNo;

export const getTodayDateString = () => formatDateISO(new Date());
