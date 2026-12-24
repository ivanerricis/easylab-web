import { z } from "zod";

/**
 * Le preferenze dell'interfaccia che il server conserva per utente (colonna `user.preferences`).
 *
 * Sono le chiavi di localStorage che il frontend già usa per tema, colori, tabelle, calendario e
 * barra laterale. Lo specchio per il frontend è `frontend/src/lib/preferenceKeys.ts`: le due
 * liste vanno tenute uguali (non c'è codice condiviso fra i due pacchetti; lo controlla
 * `sharedRules.test.ts`).
 *
 * Una whitelist e non "qualunque chiave": l'endpoint è aperto a ogni utente autenticato, e senza
 * un elenco chiuso la colonna diventerebbe uno spazio di archiviazione libero. Restano fuori di
 * proposito le notifiche chiuse (`notifications-dismissed`: hanno già la loro tabella sul server)
 * e le posizioni di scorrimento (sessionStorage, per scheda).
 */
export const preferenceExactKeys = [
    "vite-ui-theme",
    "easylab-web-theme-accent",
    "easylab-web-theme-accent-custom",
    "easylab-web-table-row-intensity",
    "easylab-web-corner-radius",
    "easylab-web-table-density",
    "easylab-web-font-size",
    "easylab-web-motion",
    "easylab-web-keyboard-shortcuts",
    "easylab-web-calendar-view",
    "easylab-web-calendar-filters",
    // La vecchia chiave globale delle righe per pagina: è ancora il ripiego delle tabelle senza scelta.
    "easylab-web-table-rows-per-page",
] as const;

/** Chiavi "a famiglia": prefisso più il nome della tabella o del gruppo (`...:interventions`). */
export const preferenceKeyPrefixes = [
    "easylab-web-table-rows-per-page:",
    "easylab-web-table-column-widths:",
    "easylab-web-table-hidden-columns:",
    "easylab-web-table-column-order:",
    // I filtri con cui si apre un elenco (`...:interventions`), scelti in Impostazioni → Elenchi.
    "easylab-web-list-default-filters:",
    "sidebar-group-",
] as const;

export const maxPreferenceKeyLength = 100;
export const maxPreferenceValueBytes = 4 * 1024;
export const maxPreferencesTotalBytes = 64 * 1024;
/** Tetto alle voci di una sola richiesta: una richiesta legittima ne tocca poche decine. */
export const maxPreferenceEntriesPerRequest = 200;

export const isAllowedPreferenceKey = (key: string): boolean =>
    key.length > 0 &&
    key.length <= maxPreferenceKeyLength &&
    ((preferenceExactKeys as readonly string[]).includes(key) ||
        preferenceKeyPrefixes.some((prefix) => key.length > prefix.length && key.startsWith(prefix)));

const byteLength = (text: string) => Buffer.byteLength(text, "utf8");

const keySchema = z
    .string()
    .max(maxPreferenceKeyLength)
    .refine(isAllowedPreferenceKey, { message: "Chiave di preferenza non ammessa" });

const valueSchema = z.string().refine((value) => byteLength(value) <= maxPreferenceValueBytes, {
    message: "Valore di preferenza troppo grande",
});

/** Il colore principale scelto a mano: l'unica preferenza con un formato fisso, `#rrggbb`. */
export const customAccentKey = "easylab-web-theme-accent-custom";
const customAccentPattern = /^#[0-9a-fA-F]{6}$/;

export const preferencesPatchSchema = z
    .object({
        set: z
            .record(z.string(), valueSchema)
            .refine((entries) => Object.keys(entries).length <= maxPreferenceEntriesPerRequest, {
                message: "Troppe preferenze in una sola richiesta",
            })
            .refine((entries) => Object.keys(entries).every(isAllowedPreferenceKey), {
                message: "Chiave di preferenza non ammessa",
            })
            .refine((entries) => !(customAccentKey in entries) || customAccentPattern.test(entries[customAccentKey]), {
                message: "Il colore principale deve essere nel formato #rrggbb",
            })
            .optional(),
        remove: z.array(keySchema).max(maxPreferenceEntriesPerRequest).optional(),
    })
    .strict();

export type PreferencesPatch = z.infer<typeof preferencesPatchSchema>;
export type Preferences = Record<string, string>;

export const preferencesSize = (preferences: Preferences): number =>
    Object.entries(preferences).reduce((sum, [key, value]) => sum + byteLength(key) + byteLength(value), 0);

/**
 * Applica una modifica alle preferenze attuali: prima si tolgono le chiavi di `remove`, poi si
 * scrivono quelle di `set` (se una chiave è in entrambe vince `set`). Non modifica `current`.
 * Restituisce `null` se il risultato supererebbe il tetto complessivo: chi chiama risponde 400.
 */
export const mergePreferences = (current: Preferences, patch: PreferencesPatch): Preferences | null => {
    const merged: Preferences = { ...current };

    for (const key of patch.remove ?? []) {
        delete merged[key];
    }

    Object.assign(merged, patch.set ?? {});

    return preferencesSize(merged) > maxPreferencesTotalBytes ? null : merged;
};
