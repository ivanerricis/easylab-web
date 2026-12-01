import { z } from "zod";

export const PHONE_MAX_LENGTH = 20;
export const PHONE_MIN_DIGITS = 6;
export const PHONE_MAX_DIGITS = 15;

export const PHONE_INVALID_MESSAGE =
    "Numero di telefono non valido: usa solo cifre, spazi, + iniziale, - o . (da 6 a 15 cifre)";

// Solo cifre, spazi, "-" e "."; un "+" è ammesso unicamente come primo carattere.
// Niente lettere, "/" o parentesi. La lunghezza in cifre si conta a parte.
const phoneCharactersPattern = /^\+?[\d\s.-]*$/;

/**
 * La regola unica dei numeri di telefono, decisa dall'utente: il valore (senza spazi ai bordi)
 * usa solo i caratteri ammessi e ha da 6 a 15 cifre. Il frontend ha la stessa regola in
 * `frontend/src/lib/phone.ts`: se cambia una, cambia anche l'altra.
 */
export const isValidPhoneNumber = (value: string) => {
    const trimmed = value.trim();

    if (trimmed.length > PHONE_MAX_LENGTH || !phoneCharactersPattern.test(trimmed)) {
        return false;
    }

    const digits = trimmed.replace(/\D/g, "").length;

    return digits >= PHONE_MIN_DIGITS && digits <= PHONE_MAX_DIGITS;
};

/**
 * Lo schema zod del telefono, da usare in tutte le rotte. Il `trim` viene prima dei controlli;
 * `.max(20)` resta il limite sulla lunghezza totale. Un campo facoltativo si ottiene con
 * `.nullable().optional()` sul risultato: assente o null passa, ma se è compilato deve valere.
 */
export const phoneNumberSchema = z
    .string()
    .trim()
    .min(1)
    .max(PHONE_MAX_LENGTH)
    .refine(isValidPhoneNumber, { message: PHONE_INVALID_MESSAGE });
