import { eq } from "drizzle-orm";
import { db } from "../db";
import { userTable } from "../db/schema";
import { ApiError } from "./apiError";
import { mergePreferences, type Preferences, type PreferencesPatch } from "./preferenceKeys";

export const getUserPreferences = async (userId: number): Promise<Preferences> => {
    const [row] = await db
        .select({ preferences: userTable.preferences })
        .from(userTable)
        .where(eq(userTable.id, userId));

    if (!row) {
        throw new ApiError("Utente non trovato", 404);
    }

    return row.preferences;
};

/**
 * Legge, unisce e riscrive le preferenze nella stessa transazione, con la riga bloccata
 * (`FOR UPDATE`): due dispositivi che salvano insieme si accodano invece di sovrascriversi, e
 * ognuno vede le chiavi scritte dall'altro. Senza il blocco la seconda scrittura partirebbe da
 * una copia vecchia e cancellerebbe in silenzio quella della prima.
 */
export const patchUserPreferences = async (userId: number, patch: PreferencesPatch): Promise<Preferences> =>
    db.transaction(async (tx) => {
        const [row] = await tx
            .select({ preferences: userTable.preferences })
            .from(userTable)
            .where(eq(userTable.id, userId))
            .for("update");

        if (!row) {
            throw new ApiError("Utente non trovato", 404);
        }

        const merged = mergePreferences(row.preferences, patch);

        if (!merged) {
            throw new ApiError("Le preferenze salvate superano la dimensione massima consentita", 400);
        }

        await tx.update(userTable).set({ preferences: merged }).where(eq(userTable.id, userId));

        return merged;
    });
