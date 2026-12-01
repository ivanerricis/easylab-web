/**
 * La regola dei numeri di telefono, la stessa del server (`backend/src/routes/phone.ts`): solo
 * cifre, spazi, un "+" iniziale e i separatori "-" e "."; da 6 a 15 cifre (si contano solo le
 * cifre); al massimo 20 caratteri in tutto. Niente lettere, "/" o parentesi.
 * Se cambia una delle due, cambia anche l'altra.
 */
export const PHONE_MAX_LENGTH = 20;
export const PHONE_MIN_DIGITS = 6;
export const PHONE_MAX_DIGITS = 15;

export const PHONE_INVALID_MESSAGE =
    "Numero di telefono non valido: usa solo cifre, spazi, + iniziale, - o . (da 6 a 15 cifre)";

const phoneCharactersPattern = /^\+?[\d\s.-]*$/;

/** Vero se il numero (senza spazi ai bordi) rispetta la regola. */
export const isValidPhoneNumber = (value: string) => {
    const trimmed = value.trim();

    if (trimmed.length > PHONE_MAX_LENGTH || !phoneCharactersPattern.test(trimmed)) {
        return false;
    }

    const digits = trimmed.replace(/\D/g, "").length;

    return digits >= PHONE_MIN_DIGITS && digits <= PHONE_MAX_DIGITS;
};

/**
 * Il messaggio d'errore di un campo telefono, o `undefined` se va bene. Un campo facoltativo
 * vuoto è valido; se è compilato deve rispettare la regola. Il caso "obbligatorio e vuoto" lo
 * gestisce chi chiama, con il proprio messaggio («obbligatorio»).
 */
export const phoneNumberError = (value: string): string | undefined => {
    const trimmed = value.trim();

    if (trimmed === "") {
        return undefined;
    }

    return isValidPhoneNumber(trimmed) ? undefined : PHONE_INVALID_MESSAGE;
};
