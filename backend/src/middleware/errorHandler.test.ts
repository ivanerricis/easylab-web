import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { format } from "node:util";
import { DrizzleQueryError } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { errorHandler } from "./errorHandler";
import { ApiError } from "../services/apiError";

const createResponse = () => {
    const res = {
        locals: {} as Record<string, unknown>,
        statusCode: 0,
        body: undefined as unknown,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };

    return res as unknown as Response & { statusCode: number; body: { message: string } };
};

const run = (error: unknown) => {
    const res = createResponse();
    errorHandler(
        error,
        { method: "GET", originalUrl: "/api/devices?page=2" } as Request,
        res,
        (() => {}) as NextFunction
    );
    return res;
};

describe("errorHandler", () => {
    beforeEach(() => {
        vi.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("risponde a un ApiError con il suo messaggio e il suo status", () => {
        const res = run(new ApiError("Il file di dump non esiste più", 404));

        expect(res.statusCode).toBe(404);
        expect(res.body.message).toBe("Il file di dump non esiste più");
        expect(res.locals.apiErrorMessage).toBe("Il file di dump non esiste più");
    });

    it("riconosce anche le sottoclassi di ApiError sollevate dai servizi", () => {
        class BackupManagerError extends ApiError {}
        const res = run(new BackupManagerError("È già in corso un'operazione sul database", 409));

        expect(res.statusCode).toBe(409);
        expect(res.body.message).toBe("È già in corso un'operazione sul database");
    });

    // Multer segnala il superamento del limite con un `code` testuale, che senza un ramo
    // dedicato finirebbe nel caso generico: un upload troppo grande risponderebbe "errore
    // imprevisto" con status 500, senza dire cosa è andato storto.
    it("traduce il limite di dimensione di multer in 413", () => {
        const error = Object.assign(new Error("File too large"), { code: "LIMIT_FILE_SIZE" });
        const res = run(error);

        expect(res.statusCode).toBe(413);
        expect(res.body.message).toMatch(/dimensione massima/i);
    });

    it("mappa la violazione di unicità (23505) su 409 con un messaggio per il vincolo, non il dettaglio Postgres", () => {
        const res = run({
            code: "23505",
            constraint: "user_username_unique",
            detail: "Key (username)=(mario) already exists.",
        });

        expect(res.statusCode).toBe(409);
        expect(res.body.message).toBe("Esiste già un utente con questo nome.");
        // Il dettaglio resta per il registro delle azioni, lato server.
        expect(res.locals.apiErrorMessage).toBe("Key (username)=(mario) already exists.");
    });

    it("per un vincolo di unicità non censito risponde con un messaggio generico", () => {
        const res = run({
            code: "23505",
            constraint: "altro_unique",
            detail: "Key (colonna)=(valore) already exists.",
        });

        expect(res.statusCode).toBe(409);
        expect(res.body.message).toBe("Esiste già un elemento con questi dati.");
        expect(res.body.message).not.toContain("colonna");
    });

    it("per una FK non censita non restituisce il dettaglio Postgres", () => {
        const res = run({
            code: "23503",
            constraint: "altro_fk",
            detail: 'Key (x_id)=(9) is not present in table "x".',
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Riferimento non valido");
    });

    it("traduce una FK violata in cancellazione nel messaggio sul genitore", () => {
        const res = run({
            code: "23503",
            constraint: "intervention_device_id_device_id_fk",
            message: 'update or delete on table "device" violates foreign key constraint',
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe(
            "Impossibile eliminare il dispositivo: è ancora associato a uno o più laboratori."
        );
    });

    it("traduce una FK violata in inserimento nel messaggio sul riferimento", () => {
        const res = run({
            code: "23503",
            constraint: "intervention_device_id_device_id_fk",
            message: 'insert or update on table "intervention" violates foreign key constraint',
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Il dispositivo selezionato non esiste.");
    });

    it("mappa un CHECK di riga (23514) sull'intervento su 400 col messaggio per il vincolo", () => {
        const res = run({
            code: "23514",
            constraint: "intervention_settlement_payment_check",
            message:
                'new row for relation "intervention" violates check constraint "intervention_settlement_payment_check"',
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Il pagamento non è coerente con lo stato dell'intervento");
    });

    it("mappa i CHECK del tipo di cliente sui loro messaggi", () => {
        const kind = run({ code: "23514", constraint: "customer_kind_check", message: "violates check constraint" });
        const company = run({
            code: "23514",
            constraint: "customer_company_name_check",
            message: "violates check constraint",
        });

        expect(kind.statusCode).toBe(400);
        expect(kind.body.message).toBe("Tipo di cliente non valido");
        expect(company.statusCode).toBe(400);
        expect(
            run({ code: "23514", constraint: "customer_first_name_check", message: "violates check constraint" }).body
                .message
        ).toBe("Il nome è obbligatorio per i clienti privati");
        expect(company.body.message).toBe(
            "Il nome dell'azienda è obbligatorio per le aziende (e va lasciato vuoto per i privati)"
        );
    });

    it("mappa i CHECK del laboratorio (0066) sui loro messaggi", () => {
        const messageOf = (constraint: string) =>
            run({ code: "23514", constraint, message: `violates check constraint "${constraint}"` }).body.message;

        expect(messageOf("intervention_collaborator_check")).toBe(
            "Per chiudere un intervento è necessario indicare un collaboratore"
        );
        expect(messageOf("intervention_lab_times_check")).toBe("Il laboratorio non ha orari");
        expect(messageOf("intervention_technician_price_check")).toBe(
            "Il compenso del tecnico va indicato insieme al tecnico"
        );
        expect(messageOf("intervention_prices_check")).toBe("I prezzi non possono essere negativi");
        expect(messageOf("intervention_lab_device_issue_check")).toContain("dispositivo e il difetto");
        expect(messageOf("intervention_lab_only_fields_check")).toContain("solo per un laboratorio");
    });

    it("per un CHECK non censito risponde con un messaggio generico, senza il dettaglio Postgres", () => {
        const res = run({
            code: "23514",
            constraint: "altro_check",
            detail: "Failing row contains (...).",
        });

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("I dati inseriti non sono validi.");
        // Il dettaglio è l'intera riga: nel registro resta solo il nome del vincolo.
        expect(res.locals.apiErrorMessage).toBe("I dati inseriti non sono validi. (vincolo altro_check)");
    });

    it("trova l'errore Postgres anche annidato dentro `cause`", () => {
        const cause = { code: "23502", table: "device", column: "name", detail: "Failing row contains (segreta)." };
        const res = run(new Error("wrapper", { cause }));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Campo obbligatorio mancante");
        expect(res.locals.apiErrorMessage).toBe("Campo obbligatorio mancante (colonna device.name)");
    });

    it("non espone il dettaglio Postgres al client sugli errori non gestiti", () => {
        const res = run({ message: 'relation "report" does not exist', detail: "interno" });

        expect(res.statusCode).toBe(500);
        expect(res.body.message).toBe("Si è verificato un errore imprevisto. Riprova più tardi.");
        expect(res.body.message).not.toContain("report");
        // Nel log azioni utente va il messaggio, non il dettaglio.
        expect(res.locals.apiErrorMessage).toBe('relation "report" does not exist');
    });

    it("mette sigla e percorso davanti allo stack di un errore non gestito", () => {
        const res = createResponse();
        res.locals.requestId = "a1b2c3d4";
        const error = new Error("boom");

        errorHandler(
            error,
            { method: "GET", originalUrl: "/api/devices?page=2" } as Request,
            res,
            (() => {}) as NextFunction
        );

        expect(console.error).toHaveBeenCalledWith(
            expect.stringMatching(/^\[req=a1b2c3d4\] GET \/api\/devices Error: boom\n\s+at /)
        );
    });

    it("traduce la durata non valida di un contratto col nome vero del vincolo", () => {
        const res = run({ code: "23514", constraint: "contract_term_months_check" });

        expect(res.body.message).toBe("Durata del contratto non valida");
    });

    it("per unicità e FK registra il dettaglio solo se è la chiave", () => {
        const res = run({ code: "23505", constraint: "altro_unique", detail: "Failing row contains (segreta)." });

        expect(res.locals.apiErrorMessage).toBe("Esiste già un elemento con questi dati.");
    });

    /** Quello che finisce nei log, compresi i campi che `String()` non mostrerebbe. */
    const logged = () => format(...vi.mocked(console.error).mock.calls.flat());

    const queryError = (cause: Error) =>
        new DrizzleQueryError("insert into intervention values ($1, $2)", ["Mario\nRossi", "segreta"], cause);

    it.each([
        ["con codice Postgres", { code: "22001", detail: "Failing row contains (segreta).", table: "intervention" }],
        ["senza codice (connessione caduta)", {}],
    ])("non registra i valori di una query Drizzle fallita, %s", (_, extra) => {
        const res = run(queryError(Object.assign(new Error("causa del database"), extra)));

        expect(res.statusCode).toBe(500);

        for (const text of [logged(), String(res.locals.apiErrorMessage)]) {
            expect(text).not.toMatch(/segreta|Rossi|params/);
        }

        expect(logged()).toContain("Failed query: insert into intervention values ($1, $2)");
        expect(logged()).toContain("cause: Error: causa del database");
        expect(logged()).toMatch(/\n\s+at /);
    });

    it("a risposta già partita passa a Express una copia senza i valori della query", () => {
        const res = createResponse();
        Object.assign(res, { headersSent: true });
        const next = vi.fn();

        errorHandler(
            queryError(new Error("boom")),
            { method: "GET", originalUrl: "/api/x" } as Request,
            res,
            next as NextFunction
        );

        expect(next).toHaveBeenCalledOnce();
        expect(format(next.mock.calls[0][0])).toContain("Failed query");
        expect(format(next.mock.calls[0][0])).not.toMatch(/segreta|Rossi/);
        expect(res.statusCode).toBe(0);
    });

    it("non scambia per un errore del parser un errore qualsiasi con uno status", () => {
        const res = run(Object.assign(new Error("boom"), { status: 400, type: "altro" }));

        expect(res.statusCode).toBe(500);
    });
});
