import { useCallback, useEffect, useState } from "react";
import { preferencesHydratedEvent } from "@/lib/preferencesSync";
import { safeStorage } from "@/lib/safeStorage";

/**
 * Il meccanismo comune ai filtri predefiniti degli elenchi (Impostazioni → Elenchi): un JSON per
 * elenco in localStorage, sotto `easylab-web-list-default-filters:<elenco>`, che `preferencesSync`
 * porta sul server e su ogni dispositivo dell'account. Ogni elenco porta la sua `parse`, che scarta
 * ciò che non riconosce.
 */
export const listDefaultsKeyPrefix = "easylab-web-list-default-filters:";

/** Un JSON rotto, o che non è un oggetto, vale «nessun predefinito» (`null`). */
export const parseDefaultsRecord = (raw: string | null): Record<string, unknown> | null => {
    if (raw === null) {
        return null;
    }

    let parsed: unknown;

    try {
        parsed = JSON.parse(raw);
    } catch {
        return null;
    }

    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
};

/**
 * I predefiniti di un elenco, riletti quando le preferenze del server arrivano nel browser
 * (accesso) o cambiano in un'altra scheda; `setDefaults` salva subito. `parse` deve stare fuori dal
 * componente (riferimento stabile).
 */
export const useListDefaults = <T extends object>(
    key: string,
    parse: (raw: string | null) => T
): { defaults: T; setDefaults: (next: T) => void } => {
    const [defaults, setDefaultsState] = useState<T>(() => parse(safeStorage.get(key)));

    useEffect(() => {
        const reload = () => setDefaultsState(parse(safeStorage.get(key)));
        const onStorage = (event: StorageEvent) => {
            if (event.key === null || event.key === key) {
                reload();
            }
        };

        window.addEventListener(preferencesHydratedEvent, reload);
        window.addEventListener("storage", onStorage);

        return () => {
            window.removeEventListener(preferencesHydratedEvent, reload);
            window.removeEventListener("storage", onStorage);
        };
    }, [key, parse]);

    const setDefaults = useCallback(
        (next: T) => {
            // Si riscrivono solo i campi riconosciuti, in ordine fisso: il valore resta piccolo e stabile.
            const clean = parse(JSON.stringify(next));

            if (Object.keys(clean).length === 0) {
                safeStorage.remove(key);
            } else {
                safeStorage.set(key, JSON.stringify(clean));
            }

            setDefaultsState(parse(safeStorage.get(key)));
        },
        [key, parse]
    );

    return { defaults, setDefaults };
};
