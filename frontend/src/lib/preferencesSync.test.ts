import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getOwnPreferences = vi.fn();
const patchOwnPreferences = vi.fn();

vi.mock("@/lib/api/auth", () => ({
    getOwnPreferences: (...args: unknown[]) => getOwnPreferences(...args),
    patchOwnPreferences: (...args: unknown[]) => patchOwnPreferences(...args),
}));

import { safeStorage } from "./safeStorage";
import {
    disablePreferencesSync,
    enablePreferencesSync,
    flushPreferences,
    hydratePreferences,
    preferencesHydratedEvent,
    preferencesOwnerKey,
} from "./preferencesSync";
import { isSyncedPreferenceKey } from "./preferenceKeys";

const httpError = (status: number) =>
    Object.assign(new Error(`status ${status}`), { isAxiosError: true, response: { status, data: {} } });

beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    localStorage.clear();
    patchOwnPreferences.mockResolvedValue({});
});

afterEach(() => {
    disablePreferencesSync();
    vi.useRealTimers();
});

describe("isSyncedPreferenceKey", () => {
    it("ammette le chiavi delle preferenze e rifiuta il resto", () => {
        expect(isSyncedPreferenceKey("vite-ui-theme")).toBe(true);
        expect(isSyncedPreferenceKey("easylab-web-table-column-widths:interventions")).toBe(true);
        expect(isSyncedPreferenceKey("easylab-web-list-default-filters:interventions")).toBe(true);
        expect(isSyncedPreferenceKey("easylab-web-list-default-filters:")).toBe(false);
        expect(isSyncedPreferenceKey("sidebar-group-settings")).toBe(true);
        expect(isSyncedPreferenceKey("notifications-dismissed")).toBe(false);
        expect(isSyncedPreferenceKey(preferencesOwnerKey)).toBe(false);
        expect(isSyncedPreferenceKey("sidebar-group-")).toBe(false);
    });
});

describe("invio delle modifiche", () => {
    it("non fa niente finché non è acceso", async () => {
        safeStorage.set("vite-ui-theme", "dark");

        await vi.advanceTimersByTimeAsync(5000);

        expect(patchOwnPreferences).not.toHaveBeenCalled();
    });

    it("raccoglie le scritture in un solo invio dopo un secondo", async () => {
        enablePreferencesSync();

        safeStorage.set("vite-ui-theme", "dark");
        safeStorage.set("easylab-web-font-size", "lg");
        safeStorage.set("vite-ui-theme", "light");
        safeStorage.remove("easylab-web-corner-radius");

        await vi.advanceTimersByTimeAsync(999);
        expect(patchOwnPreferences).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);

        expect(patchOwnPreferences).toHaveBeenCalledOnce();
        expect(patchOwnPreferences).toHaveBeenCalledWith({
            set: { "vite-ui-theme": "light", "easylab-web-font-size": "lg" },
            remove: ["easylab-web-corner-radius"],
        });
    });

    it("ignora le chiavi fuori dalla whitelist e i valori sopra i 4 KB", async () => {
        enablePreferencesSync();

        safeStorage.set("notifications-dismissed", "[]");
        safeStorage.set("easylab-web-table-column-order:x", "a".repeat(4097));
        await vi.advanceTimersByTimeAsync(2000);

        expect(patchOwnPreferences).not.toHaveBeenCalled();
    });

    it("con la rete assente tiene le modifiche e le rimanda quando la scheda torna visibile", async () => {
        enablePreferencesSync();
        patchOwnPreferences.mockRejectedValueOnce(Object.assign(new Error("Network Error"), { isAxiosError: true }));

        safeStorage.set("vite-ui-theme", "dark");
        await vi.advanceTimersByTimeAsync(1000);
        expect(patchOwnPreferences).toHaveBeenCalledTimes(1);

        // Nessun nuovo tentativo da solo: si riprova alla prossima occasione.
        await vi.advanceTimersByTimeAsync(10_000);
        expect(patchOwnPreferences).toHaveBeenCalledTimes(1);

        document.dispatchEvent(new Event("visibilitychange"));
        await vi.advanceTimersByTimeAsync(0);

        expect(patchOwnPreferences).toHaveBeenCalledTimes(2);
        expect(patchOwnPreferences).toHaveBeenLastCalledWith({ set: { "vite-ui-theme": "dark" } });
    });

    it("scarta le modifiche rifiutate dal server con un 4xx, che non cambierebbe risposta", async () => {
        enablePreferencesSync();
        patchOwnPreferences.mockRejectedValueOnce(httpError(400));

        safeStorage.set("vite-ui-theme", "dark");
        await vi.advanceTimersByTimeAsync(1000);
        document.dispatchEvent(new Event("visibilitychange"));
        await vi.advanceTimersByTimeAsync(0);

        expect(patchOwnPreferences).toHaveBeenCalledTimes(1);
    });

    it("con un errore del server (5xx) riprova", async () => {
        enablePreferencesSync();
        patchOwnPreferences.mockRejectedValueOnce(httpError(502));

        safeStorage.set("vite-ui-theme", "dark");
        await vi.advanceTimersByTimeAsync(1000);
        await flushPreferences();

        expect(patchOwnPreferences).toHaveBeenCalledTimes(2);
    });

    it("spento (logout) dimentica ciò che era in coda e non scrive più", async () => {
        enablePreferencesSync();
        safeStorage.set("vite-ui-theme", "dark");

        disablePreferencesSync();
        safeStorage.set("easylab-web-font-size", "lg");
        await vi.advanceTimersByTimeAsync(5000);

        expect(patchOwnPreferences).not.toHaveBeenCalled();
    });
});

describe("idratazione all'accesso", () => {
    it("per lo stesso utente vince il server, e le chiavi che ha solo il browser salgono", async () => {
        localStorage.setItem(preferencesOwnerKey, "7");
        localStorage.setItem("vite-ui-theme", "light");
        localStorage.setItem("easylab-web-font-size", "lg");
        getOwnPreferences.mockResolvedValue({ "vite-ui-theme": "dark", "easylab-web-corner-radius": "round" });
        const hydrated = vi.fn();
        window.addEventListener(preferencesHydratedEvent, hydrated);

        await hydratePreferences(7);

        expect(localStorage.getItem("vite-ui-theme")).toBe("dark");
        expect(localStorage.getItem("easylab-web-corner-radius")).toBe("round");
        expect(localStorage.getItem("easylab-web-font-size")).toBe("lg");
        expect(hydrated).toHaveBeenCalledOnce();

        await vi.advanceTimersByTimeAsync(1000);

        // Solo ciò che mancava al server: i valori scritti dall'idratazione non tornano indietro.
        expect(patchOwnPreferences).toHaveBeenCalledOnce();
        expect(patchOwnPreferences).toHaveBeenCalledWith({ set: { "easylab-web-font-size": "lg" } });

        window.removeEventListener(preferencesHydratedEvent, hydrated);
    });

    it("per un altro utente cancella le chiavi del browser e prende quelle del server", async () => {
        localStorage.setItem(preferencesOwnerKey, "3");
        localStorage.setItem("vite-ui-theme", "light");
        localStorage.setItem("easylab-web-font-size", "lg");
        localStorage.setItem("notifications-dismissed", '["a"]');
        getOwnPreferences.mockResolvedValue({ "vite-ui-theme": "dark" });

        await hydratePreferences(7);
        await vi.advanceTimersByTimeAsync(2000);

        expect(localStorage.getItem("vite-ui-theme")).toBe("dark");
        expect(localStorage.getItem("easylab-web-font-size")).toBeNull();
        // Ciò che non è una preferenza sincronizzata non si tocca.
        expect(localStorage.getItem("notifications-dismissed")).toBe('["a"]');
        expect(localStorage.getItem(preferencesOwnerKey)).toBe("7");
        expect(patchOwnPreferences).not.toHaveBeenCalled();
    });

    it("a sincronizzazione già accesa non perde una scelta ancora in coda", async () => {
        localStorage.setItem(preferencesOwnerKey, "7");
        enablePreferencesSync();
        safeStorage.set("vite-ui-theme", "dark");
        // Il server ha ancora il valore vecchio finché la coda non è partita.
        getOwnPreferences.mockImplementation(async () => {
            const sent = patchOwnPreferences.mock.calls.some(([body]) => body.set?.["vite-ui-theme"] === "dark");

            return sent ? { "vite-ui-theme": "dark" } : { "vite-ui-theme": "light" };
        });

        await hydratePreferences(7);

        expect(localStorage.getItem("vite-ui-theme")).toBe("dark");
        expect(patchOwnPreferences).toHaveBeenCalledWith({ set: { "vite-ui-theme": "dark" } });
    });

    it("su un browser senza proprietario le scelte di prima salgono sul server", async () => {
        localStorage.setItem("easylab-web-theme-accent", "forest");
        getOwnPreferences.mockResolvedValue({});

        await hydratePreferences(7);
        await vi.advanceTimersByTimeAsync(1000);

        expect(localStorage.getItem(preferencesOwnerKey)).toBe("7");
        expect(patchOwnPreferences).toHaveBeenCalledWith({ set: { "easylab-web-theme-accent": "forest" } });
    });

    it("se il server non risponde lascia il browser com'è e accende comunque la sincronizzazione", async () => {
        localStorage.setItem(preferencesOwnerKey, "3");
        localStorage.setItem("vite-ui-theme", "light");
        getOwnPreferences.mockRejectedValue(httpError(502));

        await hydratePreferences(7);

        expect(localStorage.getItem("vite-ui-theme")).toBe("light");
        expect(localStorage.getItem(preferencesOwnerKey)).toBe("3");

        safeStorage.set("easylab-web-font-size", "sm");
        await vi.advanceTimersByTimeAsync(1000);

        expect(patchOwnPreferences).toHaveBeenCalledWith({ set: { "easylab-web-font-size": "sm" } });
    });
});
