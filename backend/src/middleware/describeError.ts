type LoggableError = {
    name?: string;
    message?: string;
    code?: string;
    constraint?: string;
    table?: string;
    column?: string;
    stack?: string;
    cause?: unknown;
};

// Il messaggio di `DrizzleQueryError` finisce con "params: ..." e i valori della query: dati dei
// clienti e password. Si taglia da lì alla fine, perché un valore può andare a capo.
export const withoutParams = (message: string): string => message.split(/\r?\nparams:/)[0];

/**
 * Una riga da mostrare in pagina: il messaggio della causa più interna, perché quello di
 * `DrizzleQueryError` è la query intera.
 */
export const rootErrorMessage = (error: unknown): string => {
    let current = error;

    for (let depth = 0; depth < 10 && current instanceof Error && current.cause instanceof Error; depth += 1) {
        current = current.cause;
    }

    const message = current instanceof Error ? withoutParams(current.message).trim() : "";

    return message || "Errore sconosciuto";
};

/**
 * L'errore per i log: solo campi scelti, mai l'oggetto intero (`params`, `detail` e `body`
 * contengono i dati della richiesta). Segue la catena di `cause`.
 */
export const describeError = (error: unknown, visited = new Set<object>()): string => {
    if (typeof error !== "object" || error === null) {
        return typeof error === "string" ? withoutParams(error) : `valore lanciato di tipo ${typeof error}`;
    }

    if (visited.has(error)) {
        return "(causa circolare)";
    }

    visited.add(error);

    const { name, message, code, constraint, table, column, stack, cause } = error as LoggableError;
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
