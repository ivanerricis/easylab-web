import { getOwnPreferences, patchOwnPreferences } from "@/lib/api/auth";
import { getApiErrorStatus } from "@/lib/api/errors";
import { isSyncablePreferenceValue, isSyncedPreferenceKey } from "@/lib/preferenceKeys";
import { safeStorage, setStorageWriteListener } from "@/lib/safeStorage";

/**
 * Le preferenze dell'interfaccia (tema, colori, tabelle, calendario...) seguono l'utente da un
 * dispositivo all'altro.
 *
 * `localStorage` resta la fonte viva: tutto il codice continua a leggere e scrivere lì, e le
 * pagine non sanno niente del server. Questo modulo si limita a due cose:
 * - ascoltare le scritture di `safeStorage` sulle chiavi della whitelist e mandarle al server,
 *   in blocco dopo una pausa (una scelta come la larghezza di una colonna scrive a raffica);
 * - all'accesso, prima di mostrare l'app, portare in `localStorage` quello che il server ha.
 *
 * Finché non è acceso (`enable`) non fa niente: fuori da una sessione non c'è un utente a cui
 * attribuire le scelte.
 */

/** Di chi sono le preferenze che stanno ora nel browser: l'id dell'utente che ha fatto l'ultimo accesso. */
export const preferencesOwnerKey = "easylab-web-prefs-owner";
/** Evento sulla `window` a fine idratazione: chi ha applicato le preferenze all'avvio le riapplica. */
export const preferencesHydratedEvent = "easylab:prefs-hydrated";

const debounceMs = 1000;

type PendingChange = string | null;

let enabled = false;
// Vero mentre si scrive nel browser ciò che arriva dal server: non è una scelta dell'utente e
// non deve tornare al server come modifica.
let applyingServerState = false;
let timer: ReturnType<typeof setTimeout> | null = null;
let inFlight: Promise<void> | null = null;
// chiave -> nuovo valore, oppure `null` se la chiave è stata tolta. L'ultima scrittura vince.
const pending = new Map<string, PendingChange>();

const scheduleFlush = () => {
    if (timer !== null) {
        clearTimeout(timer);
    }

    timer = setTimeout(() => {
        timer = null;
        void flushPreferences();
    }, debounceMs);
};

const queueChange = (key: string, value: PendingChange) => {
    if (!enabled || applyingServerState || !isSyncedPreferenceKey(key)) {
        return;
    }

    // Un valore troppo grande il server lo rifiuterebbe, e con lui tutto il blocco: resta locale.
    if (value !== null && !isSyncablePreferenceValue(value)) {
        return;
    }

    pending.set(key, value);
    scheduleFlush();
};

/**
 * Manda al server le modifiche in attesa. Con la rete assente o un errore del server le tiene e
 * riprova alla prossima occasione (una nuova scelta, o la scheda che torna visibile); con un
 * rifiuto 4xx le scarta, perché ripetere la stessa richiesta darebbe sempre la stessa risposta.
 */
export const flushPreferences = async (): Promise<void> => {
    if (timer !== null) {
        clearTimeout(timer);
        timer = null;
    }

    if (inFlight) {
        // Una richiesta in corso: si accoda dopo, così le modifiche arrivano nell'ordine in cui
        // sono state fatte.
        await inFlight;
    }

    if (!enabled || pending.size === 0) {
        return;
    }

    const batch = new Map(pending);
    pending.clear();

    const set: Record<string, string> = {};
    const remove: string[] = [];

    for (const [key, value] of batch) {
        if (value === null) {
            remove.push(key);
        } else {
            set[key] = value;
        }
    }

    inFlight = patchOwnPreferences({
        ...(Object.keys(set).length > 0 ? { set } : {}),
        ...(remove.length > 0 ? { remove } : {}),
    })
        .then(() => undefined)
        .catch((error: unknown) => {
            const status = getApiErrorStatus(error);

            if (
                status !== null &&
                status >= 400 &&
                status < 500 &&
                status !== 401 &&
                status !== 408 &&
                status !== 429
            ) {
                return;
            }

            // Si rimette in coda solo ciò che nel frattempo non è stato riscritto.
            for (const [key, value] of batch) {
                if (!pending.has(key)) {
                    pending.set(key, value);
                }
            }
        })
        .finally(() => {
            inFlight = null;
        });

    await inFlight;
};

const onVisibilityChange = () => {
    // Sia quando la scheda si nasconde (si sta chiudendo, o si passa ad altro) sia quando torna
    // visibile (la rete è tornata): in entrambi i casi è il momento di svuotare la coda.
    if (pending.size > 0) {
        void flushPreferences();
    }
};

const onOnline = () => {
    if (pending.size > 0) {
        void flushPreferences();
    }
};

export const enablePreferencesSync = () => {
    if (enabled) {
        return;
    }

    enabled = true;
    setStorageWriteListener(queueChange);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("online", onOnline);
};

/**
 * Spegne la sincronizzazione (il logout). Le modifiche non ancora mandate si perdono: chi si
 * disconnette può prima chiamare `flushPreferences`, ma da qui in poi non c'è più un utente.
 */
export const disablePreferencesSync = () => {
    enabled = false;
    setStorageWriteListener(null);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("online", onOnline);

    if (timer !== null) {
        clearTimeout(timer);
        timer = null;
    }

    pending.clear();
};

const syncedKeysInBrowser = () => safeStorage.keys().filter(isSyncedPreferenceKey);

/**
 * All'accesso: porta in `localStorage` le preferenze del server e accende la sincronizzazione.
 * Va chiamata prima di mostrare l'app, così la prima schermata è già quella giusta.
 *
 * Di chi sono le preferenze che il browser ha già lo dice `preferencesOwnerKey`:
 * - stesso utente (o browser mai usato con la sincronizzazione, con le scelte di prima di questa
 *   funzione): vince il server, e le chiavi che ha solo il browser salgono sul server;
 * - un altro utente: le chiavi della whitelist si cancellano e restano solo quelle del server,
 *   così le scelte di un collega non diventano le tue.
 *
 * Un errore nel leggere il server non blocca l'accesso: si resta con ciò che c'è nel browser e la
 * sincronizzazione parte lo stesso, per le scelte da qui in avanti.
 */
export const hydratePreferences = async (userId: number): Promise<void> => {
    // Con la sincronizzazione già accesa (si rilegge l'utente a sessione aperta) le scelte in coda
    // partono prima: il server vince sulle chiavi che ha, e una scelta di un attimo fa verrebbe
    // riscritta con il valore vecchio nel browser mentre la coda manderebbe quello nuovo.
    if (enabled) {
        await flushPreferences();
    }

    let serverPreferences: Record<string, string> | null;

    try {
        serverPreferences = await getOwnPreferences();
    } catch {
        serverPreferences = null;
    }

    if (serverPreferences === null) {
        enablePreferencesSync();
        return;
    }

    const owner = safeStorage.get(preferencesOwnerKey);
    const sameOwner = owner === null || owner === String(userId);
    const browserKeys = syncedKeysInBrowser();
    const uploads: Array<[string, string]> = [];

    applyingServerState = true;

    try {
        if (!sameOwner) {
            for (const key of browserKeys) {
                safeStorage.remove(key);
            }
        } else {
            for (const key of browserKeys) {
                const value = safeStorage.get(key);

                if (value !== null && !(key in serverPreferences)) {
                    uploads.push([key, value]);
                }
            }
        }

        for (const [key, value] of Object.entries(serverPreferences)) {
            if (isSyncedPreferenceKey(key) && typeof value === "string" && safeStorage.get(key) !== value) {
                safeStorage.set(key, value);
            }
        }

        safeStorage.set(preferencesOwnerKey, String(userId));
    } finally {
        applyingServerState = false;
    }

    window.dispatchEvent(new Event(preferencesHydratedEvent));

    enablePreferencesSync();

    for (const [key, value] of uploads) {
        queueChange(key, value);
    }
};
