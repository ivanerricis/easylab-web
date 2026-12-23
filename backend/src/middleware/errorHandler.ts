import express from "express";
import { ApiError } from "../services/apiError";
import { readRequestId } from "./requestLogger";

type PgError = {
    code?: string;
    detail?: string;
    message?: string;
    table?: string;
    column?: string;
    constraint?: string;
};

const findPgError = (error: unknown): PgError => {
    const visited = new Set<object>();
    let current: unknown = error;

    while (current && typeof current === "object") {
        if (visited.has(current)) {
            break;
        }

        visited.add(current);

        const candidate = current as PgError & { cause?: unknown };

        if (candidate.code || candidate.detail) {
            return {
                code: candidate.code,
                detail: candidate.detail,
                message: candidate.message,
                table: candidate.table,
                column: candidate.column,
                constraint: candidate.constraint,
            };
        }

        current = (candidate as { cause?: unknown }).cause;
    }

    const fallback = error as { message?: string };
    return { message: fallback?.message };
};

// Foreign key constraint names follow drizzle-kit's default convention:
// <childTable>_<column>_<parentTable>_<parentColumn>_fk
// Kept as an explicit map (rather than parsed from the name) so wording stays
// natural in Italian and independent of Postgres' own error text/locale.
const FK_MESSAGES: Record<string, { onDeleteParent: string; onInvalidReference: string }> = {
    // Dispositivo, difetto e tecnico esterno sono i campi del laboratorio (interventi `lab`, 0066).
    intervention_device_id_device_id_fk: {
        onDeleteParent: "Impossibile eliminare il dispositivo: è ancora associato a uno o più laboratori.",
        onInvalidReference: "Il dispositivo selezionato non esiste.",
    },
    intervention_issue_id_issue_id_fk: {
        onDeleteParent: "Impossibile eliminare il guasto: è ancora associato a uno o più laboratori.",
        onInvalidReference: "Il guasto selezionato non esiste.",
    },
    intervention_technician_id_technician_id_fk: {
        onDeleteParent: "Impossibile eliminare il tecnico: è ancora assegnato a uno o più laboratori.",
        onInvalidReference: "Il tecnico selezionato non esiste.",
    },
    // SET NULL verso `collaborator`: non respinge mai un'eliminazione, resta il collaboratore inesistente.
    user_collaborator_id_collaborator_id_fk: {
        onDeleteParent: "Impossibile eliminare il collaboratore: è collegato a un utente.",
        onInvalidReference: "Il collaboratore selezionato non esiste.",
    },
    intervention_customer_id_customer_id_fk: {
        onDeleteParent: "Impossibile eliminare il cliente: è ancora associato a uno o più interventi.",
        onInvalidReference: "Il cliente selezionato non esiste.",
    },
    intervention_collaborator_id_collaborator_id_fk: {
        onDeleteParent: "Impossibile eliminare il collaboratore: è ancora associato a uno o più interventi.",
        onInvalidReference: "Il collaboratore selezionato non esiste.",
    },
    contract_customer_id_customer_id_fk: {
        onDeleteParent: "Impossibile eliminare il cliente: è ancora associato a uno o più contratti.",
        onInvalidReference: "Il cliente selezionato non esiste.",
    },
    contract_provider_id_provider_id_fk: {
        onDeleteParent: "Impossibile eliminare il fornitore: è ancora associato a uno o più contratti.",
        onInvalidReference: "Il fornitore selezionato non esiste.",
    },
    // Chiave composta (customer_id, contract_id): oltre a un contratto inesistente, scatta
    // quando il contratto è di un altro cliente rispetto a quello dell'intervento.
    intervention_customer_contract_fk: {
        onDeleteParent: "Impossibile eliminare il contratto: è ancora collegato a uno o più interventi.",
        onInvalidReference: "Il contratto selezionato non esiste o non appartiene al cliente dell'intervento.",
    },
    // In cascata verso il contratto (la cancellazione non la raggiunge mai): resta il caso di
    // una riga di assistenza agganciata a un contratto di noleggio o inesistente.
    assistance_contract_fk: {
        onDeleteParent: "Impossibile eliminare il contratto: ha ancora dati di assistenza collegati.",
        onInvalidReference: "Il contratto selezionato non esiste o non è un contratto di assistenza.",
    },
    customer_device_customer_id_customer_id_fk: {
        onDeleteParent: "Impossibile eliminare il cliente: ha ancora dei dispositivi collegati.",
        onInvalidReference: "Il cliente selezionato non esiste.",
    },
    // Le FK verso `user` di purchase_item sono SET NULL: non possono mai respingere un'eliminazione.
    purchase_item_customer_id_customer_id_fk: {
        onDeleteParent: "Impossibile eliminare il cliente: è ancora indicato in «Da acquistare».",
        onInvalidReference: "Il cliente selezionato non esiste.",
    },
    // Chiave composta (customer_id, customer_device_id): oltre a un dispositivo inesistente, scatta
    // quando il dispositivo è di un altro cliente rispetto a quello del contratto.
    contract_device_customer_device_fk: {
        onDeleteParent: "Impossibile eliminare il dispositivo: è ancora collegato a uno o più contratti.",
        onInvalidReference: "Il dispositivo selezionato non esiste o non appartiene al cliente del contratto.",
    },
    // In cascata verso il contratto (l'eliminazione non la raggiunge mai): resta il cambio del
    // cliente di un contratto con dispositivi, che la rotta rifiuta prima con un messaggio suo.
    contract_device_contract_fk: {
        onDeleteParent: "Il cliente del contratto non si può cambiare: ha dei dispositivi collegati.",
        onInvalidReference: "Il contratto selezionato non esiste.",
    },
    intervention_customer_device_id_customer_device_id_fk: {
        onDeleteParent: "Impossibile eliminare il dispositivo: è ancora indicato in uno o più interventi.",
        onInvalidReference: "Il dispositivo selezionato non esiste.",
    },
    // Chiave composta (customer_id, customer_device_id): oltre a un dispositivo inesistente, scatta
    // quando il dispositivo è di un altro cliente rispetto a quello dell'intervento.
    intervention_customer_device_fk: {
        onDeleteParent: "Impossibile eliminare il dispositivo: è ancora indicato in uno o più interventi.",
        onInvalidReference: "Il dispositivo selezionato non esiste o non appartiene al cliente dell'intervento.",
    },
    // Chiavi composte (customer_id, cartella): oltre a una cartella inesistente, scattano su una
    // cartella di un altro cliente.
    customer_folder_parent_fk: {
        onDeleteParent: "La cartella contiene altre cartelle.",
        onInvalidReference: "La cartella di destinazione non esiste o non è di questo cliente.",
    },
    customer_file_folder_fk: {
        onDeleteParent: "La cartella contiene dei file.",
        onInvalidReference: "La cartella di destinazione non esiste o non è di questo cliente.",
    },
    assistance_hours_alert_contract_id_assistance_contract_id_fk: {
        onDeleteParent: "Impossibile eliminare il contratto: ha ancora avvisi di ore collegati.",
        onInvalidReference: "Il contratto di assistenza selezionato non esiste.",
    },
};

// Stessa idea per l'unicità. Prima al client arrivava il `detail` di Postgres ("Key
// (username)=(mario) already exists."): nomi di colonne e vincoli del database, in inglese,
// a chi usa l'app. Il dettaglio resta nel registro lato server, tramite `apiErrorMessage`.
const UNIQUE_MESSAGES: Record<string, string> = {
    user_username_unique: "Esiste già un utente con questo nome.",
    device_name_lower_idx: "Esiste già un dispositivo con questo nome.",
    issue_description_lower_idx: "Esiste già un guasto con questa descrizione.",
    technician_vat_number_unique: "Esiste già un tecnico con questa partita IVA.",
    provider_provider_name_lower_idx: "Esiste già un fornitore con questo nome.",
    provider_email_unique: "Esiste già un fornitore con questa email.",
    provider_phone_number_unique: "Esiste già un fornitore con questo numero di telefono.",
    customer_device_customer_serial_lower_idx: "Questo cliente ha già un dispositivo con questo numero di serie.",
    customer_folder_name_idx: "In questa cartella c'è già una cartella con questo nome.",
    customer_file_name_idx: "In questa cartella c'è già un file con questo nome.",
};

const GENERIC_UNIQUE_MESSAGE = "Esiste già un elemento con questi dati.";
const GENERIC_NOT_NULL_MESSAGE = "Campo obbligatorio mancante";

// Come `UNIQUE_MESSAGES`: le regole di dominio erano scritte due volte ciascuna, una volta nello
// schema/rotta di creazione e una volta a mano sulla PUT, con parole non sempre identiche. Ora le
// applica un solo CHECK di riga, a qualunque scrittura, e questa mappa traduce la violazione nel
// messaggio italiano che le rotte davano prima.
const CHECK_MESSAGES: Record<string, string> = {
    customer_kind_check: "Tipo di cliente non valido",
    customer_first_name_check: "Il nome è obbligatorio per i clienti privati",
    customer_company_name_check:
        "Il nome dell'azienda è obbligatorio per le aziende (e va lasciato vuoto per i privati)",
    intervention_type_check: "Tipo di intervento non valido",
    intervention_status_check: "Stato dell'intervento non valido",
    intervention_settlement_check: "Stato di chiusura dell'intervento non valido",
    intervention_settlement_status_check: "Un intervento chiuso deve avere uno stato di chiusura",
    intervention_settlement_payment_check: "Il pagamento non è coerente con lo stato dell'intervento",
    intervention_settlement_contract_check:
        "Un intervento con contratto si chiude come «Completato (contratto)», e solo lui",
    intervention_invoice_fields_check: "Numero e data della fattura si indicano solo per un intervento fatturato",
    contract_type_check: "Tipo di contratto non valido",
    contract_status_check: "Stato del contratto non valido",
    contract_term_months_check: "Durata del contratto non valida",
    assistance_contract_type_check: "Il contratto non è un contratto di assistenza",
    assistance_package_check: "Pacchetto di ore non valido per questo tipo di assistenza",
    assistance_hours_alert_kind_check: "Tipo di avviso ore non valido",
    customer_device_type_check: "Tipo di dispositivo non valido",
    purchase_item_quantity_check: "La quantità deve essere almeno 1",
    purchase_item_material_check: "Il materiale non può essere vuoto",
    intervention_collaborator_check: "Per chiudere un intervento è necessario indicare un collaboratore",
    intervention_lab_device_issue_check:
        "Il dispositivo e il difetto si indicano solo per un laboratorio, e lì sono obbligatori",
    intervention_lab_only_fields_check:
        "Password, caricatore, backup, avvisato, ritirato e tecnico esterno si indicano solo per un laboratorio",
    intervention_lab_times_check: "Il laboratorio non ha orari",
    intervention_technician_price_check: "Il compenso del tecnico va indicato insieme al tecnico",
    intervention_prices_check: "I prezzi non possono essere negativi",
    cash_movement_kind_check: "Tipo di movimento di cassa non valido",
    cash_movement_amount_check: "L'importo deve essere maggiore di zero",
    cash_movement_reference_check: "Il movimento di cassa non è coerente con l'intervento collegato",
    cash_movement_reason_check: "La motivazione è obbligatoria per aggiunte e prelievi",
};

const GENERIC_CHECK_MESSAGE = "I dati inseriti non sono validi.";

const foreignKeyViolationMessage = ({ constraint, message }: PgError): string => {
    const known = constraint ? FK_MESSAGES[constraint] : undefined;

    if (!known) {
        return "Riferimento non valido";
    }

    // The `table` field is unreliable here — Postgres always reports the
    // referencing (child) table there regardless of which side of the FK was
    // violated. The message prefix is the only signal that distinguishes a
    // blocked delete ("update or delete on table <parent>...") from an insert
    // referencing a non-existent row ("insert or update on table <child>...").
    const isDeleteBlockedByReference = message?.startsWith("update or delete");

    return isDeleteBlockedByReference ? known.onDeleteParent : known.onInvalidReference;
};

const GENERIC_ERROR_MESSAGE = "Si è verificato un errore imprevisto. Riprova più tardi.";

// Gli errori di multer hanno un campo `code` come quelli di Postgres, ma testuale: senza
// riconoscerli qui finirebbero nel ramo generico, e un file troppo grande risponderebbe
// "errore imprevisto" con status 500 invece di dire cosa è successo.
const MULTER_MESSAGES: Record<string, { message: string; status: number }> = {
    LIMIT_FILE_SIZE: { message: "Il file caricato supera la dimensione massima consentita", status: 413 },
    LIMIT_UNEXPECTED_FILE: { message: "Campo file non atteso nella richiesta", status: 400 },
};

// Errori di `express.json()` (body-parser e raw-body), riconosciuti dal `type`: uno `status`
// qualsiasi non basta. Messaggi fissi anche per il registro: l'errore porta il corpo grezzo in
// `body`, e il messaggio di V8 sul JSON non valido ne cita un pezzo, password del login compresa.
const BODY_PARSER_MESSAGES: Record<string, string> = {
    "entity.parse.failed": "La richiesta non è un JSON valido",
    "entity.too.large": "La richiesta è troppo grande",
    "charset.unsupported": "Codifica dei caratteri della richiesta non supportata",
    "encoding.unsupported": "Compressione della richiesta non supportata",
    "request.aborted": "La richiesta è stata interrotta",
    "request.size.invalid": "La dimensione della richiesta non corrisponde a quella dichiarata",
};

const findBodyParserError = (error: unknown): { message: string; status: number } | undefined => {
    const { type, status } = (error ?? {}) as { type?: unknown; status?: unknown };

    if (typeof type !== "string" || !Object.hasOwn(BODY_PARSER_MESSAGES, type)) {
        return undefined;
    }

    return typeof status === "number" && status >= 400 && status < 500
        ? { message: BODY_PARSER_MESSAGES[type], status }
        : undefined;
};

// Il messaggio di `DrizzleQueryError` finisce con "params: ..." e i valori della query: dati dei
// clienti e password. Si taglia da lì alla fine, perché un valore può andare a capo.
const withoutParams = (message: string): string => message.split(/\r?\nparams:/)[0];

/**
 * L'errore per i log: solo campi scelti, mai l'oggetto intero (`params`, `detail` e `body`
 * contengono i dati della richiesta). Segue la catena di `cause`.
 */
const describeError = (error: unknown, visited = new Set<object>()): string => {
    if (typeof error !== "object" || error === null) {
        return typeof error === "string" ? withoutParams(error) : `valore lanciato di tipo ${typeof error}`;
    }

    if (visited.has(error)) {
        return "(causa circolare)";
    }

    visited.add(error);

    const { name, message, code, constraint, table, column, stack, cause } = error as PgError & {
        name?: string;
        stack?: string;
        cause?: unknown;
    };
    const text = typeof message === "string" ? message : "";
    const fields = Object.entries({ code, constraint, table, column })
        .filter(([, value]) => value)
        .map(([key, value]) => `${key}=${value}`);
    let description = `${name ?? "Error"}: ${withoutParams(text)}`;

    if (fields.length) {
        description += ` (${fields.join(", ")})`;
    }

    // Lo stack comincia ripetendo il messaggio, params compresi: se ne tiene solo quello che segue,
    // e se il messaggio non ci si ritrova lo si lascia fuori.
    if (typeof stack === "string") {
        const start = stack.indexOf(text);
        const firstFrame = start < 0 ? -1 : stack.indexOf("\n", start + text.length);

        if (firstFrame >= 0) {
            description += stack.slice(firstFrame);
        }
    }

    return cause ? `${description}\ncause: ${describeError(cause, visited)}` : description;
};

export const errorHandler = (
    error: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction
) => {
    // La sigla e il percorso davanti allo stack: la riga del requestLogger dice utente e durata
    // della stessa richiesta, e senza questo legame lo stack resterebbe anonimo.
    const where = () => `[req=${readRequestId(res)}] ${req.method} ${req.originalUrl.split("?")[0]}`;

    // Risposta già partita: può solo chiuderla il gestore di Express, che però stampa lo stack
    // di quello che riceve. Gli si passa quindi una copia ripulita, non l'originale.
    if (res.headersSent) {
        const safeError = new Error("Errore dopo l'invio della risposta");
        safeError.stack = `${where()} ${describeError(error)}`;
        next(safeError);
        return;
    }

    // Errore sollevato di proposito da un servizio: il messaggio è già scritto per chi
    // usa l'app, e lo status dice cosa è successo. Va gestito prima delle euristiche su
    // Postgres, che qui non hanno niente da riconoscere.
    if (error instanceof ApiError) {
        res.locals.apiErrorMessage = error.message;
        res.status(error.statusCode).json({ message: error.message });
        return;
    }

    const multerError = error instanceof Error ? MULTER_MESSAGES[(error as { code?: string }).code ?? ""] : undefined;

    if (multerError) {
        res.locals.apiErrorMessage = multerError.message;
        res.status(multerError.status).json({ message: multerError.message });
        return;
    }

    const parserError = findBodyParserError(error);

    if (parserError) {
        res.locals.apiErrorMessage = parserError.message;
        res.status(parserError.status).json({ message: parserError.message });
        return;
    }

    const pgError = findPgError(error);
    const { code, detail, message, constraint, table, column } = pgError;
    // Il `detail` di unicità e chiave esterna contiene solo la chiave ("Key (x)=(y) ...").
    const keyDetail = detail?.startsWith("Key (") ? detail : undefined;

    // Nei casi riconosciuti il client riceve un messaggio scritto per lui. Nel registro delle azioni
    // il `detail` di Postgres va solo se è la chiave: su CHECK e NOT NULL è l'intera riga, password
    // del dispositivo compresa, e lì si annota il nome del vincolo o della colonna.
    if (code === "23505") {
        const clientMessage = (constraint && UNIQUE_MESSAGES[constraint]) || GENERIC_UNIQUE_MESSAGE;
        res.locals.apiErrorMessage = keyDetail ?? clientMessage;
        res.status(409).json({ message: clientMessage });
        return;
    }

    if (code === "23503") {
        const clientMessage = foreignKeyViolationMessage(pgError);
        res.locals.apiErrorMessage = keyDetail ?? clientMessage;
        res.status(400).json({ message: clientMessage });
        return;
    }

    if (code === "23502") {
        res.locals.apiErrorMessage = column
            ? `${GENERIC_NOT_NULL_MESSAGE} (colonna ${table}.${column})`
            : GENERIC_NOT_NULL_MESSAGE;
        res.status(400).json({ message: GENERIC_NOT_NULL_MESSAGE });
        return;
    }

    if (code === "23514") {
        const clientMessage = (constraint && CHECK_MESSAGES[constraint]) || GENERIC_CHECK_MESSAGE;
        res.locals.apiErrorMessage = constraint ? `${clientMessage} (vincolo ${constraint})` : clientMessage;
        res.status(400).json({ message: clientMessage });
        return;
    }

    // Errore non gestito: al client va un messaggio generico, e nei log mai `detail` né i valori
    // della query, perché non si sa cosa contengano.
    console.error(`${where()} ${describeError(error)}`);
    res.locals.apiErrorMessage = (message && withoutParams(message)) || GENERIC_ERROR_MESSAGE;
    res.status(500).json({ message: GENERIC_ERROR_MESSAGE });
};
