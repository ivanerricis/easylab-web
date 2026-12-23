import { z } from "zod";

/**
 * I campi che Postgres rifiuta con un errore non gestito (500) se si controlla solo la forma: un
 * giorno che non esiste, un'ora oltre le 23:59, un numero più grande di una colonna `integer`.
 */

/** Il massimo di una colonna `integer` di Postgres. */
const maxInt32 = 2_147_483_647;

/** Il tetto dei prezzi in euro interi: largo per un lavoro vero, lontano dal limite della colonna. */
const maxPriceEuros = 1_000_000;

/** "2026-02-31" ha la forma giusta: si riconverte la data e si controlla che sia la stessa. */
export const isRealDay = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) {
        return false;
    }

    const parsed = new Date(`${value}T00:00:00Z`);

    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
};

export const daySchema = (message = "La data non è valida") => z.string().refine(isRealDay, { message });

/** "HH:mm", con i secondi facoltativi: la scheda di modifica rimanda l'orario come l'ha letto. */
export const timeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "L'ora non è valida");

export const monthSchema = z.string().regex(/^(?!0000)\d{4}-(0[1-9]|1[0-2])$/, "Il mese non è valido");

const idMessage = "L'identificativo non è valido";
export const idSchema = z.coerce.number().int().positive().max(maxInt32, idMessage);
/** Come `idSchema`, per chi ha già un numero e non vuole conversioni da altri tipi. */
export const strictIdSchema = z.number().int().positive().max(maxInt32, idMessage);

export const priceSchema = z.coerce
    .number()
    .int()
    .min(0)
    .max(maxPriceEuros, "Il prezzo può essere al massimo 1.000.000 €");
