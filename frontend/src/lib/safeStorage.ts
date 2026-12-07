/**
 * `localStorage` che non lancia mai.
 *
 * Con i dati del sito bloccati (impostazione del browser, criteri aziendali, alcune finestre
 * private) il solo accesso a `window.localStorage` lancia `SecurityError`, e `setItem` lancia
 * `QuotaExceededError` quando lo spazio è finito. Le preferenze (tema, colori, vista del
 * calendario) si leggono già durante il primo render, e il `ThemeProvider` sta sopra il limite
 * d'errore dell'app: un'eccezione lì era uno schermo bianco. Senza storage le preferenze
 * tornano ai valori predefiniti e le scelte valgono finché la pagina resta aperta.
 */

type WriteListener = (key: string, value: string | null) => void;

// Chi vuole sapere delle scritture (la sincronizzazione delle preferenze sul server, vedi
// `preferencesSync`). Un solo ascoltatore e un'importazione in una sola direzione: `safeStorage`
// non conosce la rete, e chi lo usa non deve sapere che dietro c'è una sincronizzazione.
let writeListener: WriteListener | null = null;

export const setStorageWriteListener = (listener: WriteListener | null) => {
    writeListener = listener;
};

export const safeStorage = {
    get: (key: string): string | null => {
        try {
            return window.localStorage.getItem(key);
        } catch {
            return null;
        }
    },
    set: (key: string, value: string) => {
        try {
            window.localStorage.setItem(key, value);
        } catch {
            // Vedi sopra: la scelta resta in memoria finché la pagina è aperta.
        }

        // Anche con lo storage che rifiuta la scrittura: la scelta fatta dall'utente resta
        // una scelta, e il server la può conservare comunque.
        writeListener?.(key, value);
    },
    remove: (key: string) => {
        try {
            window.localStorage.removeItem(key);
        } catch {
            // Come `set`.
        }

        writeListener?.(key, null);
    },
    /** Tutte le chiavi presenti (vuoto se lo storage non è accessibile). */
    keys: (): string[] => {
        try {
            return Array.from({ length: window.localStorage.length }, (_, index) =>
                window.localStorage.key(index)
            ).filter((key): key is string => key !== null);
        } catch {
            return [];
        }
    },
};
