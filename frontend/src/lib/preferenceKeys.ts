/**
 * Le chiavi di localStorage che si sincronizzano sul server (`user.preferences`): tema, colori,
 * tabelle, filtri predefiniti degli elenchi, calendario, barra laterale. È lo specchio di `backend/src/services/preferenceKeys.ts`,
 * che è la whitelist vera (il server rifiuta il resto): le due liste vanno tenute uguali
 * (lo controlla `backend/src/sharedRules.test.ts`).
 *
 * Fuori di proposito: `notifications-dismissed` (le notifiche chiuse hanno già la loro tabella sul
 * server) e le posizioni di scorrimento (sessionStorage, per scheda).
 */
export const exactKeys: readonly string[] = [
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
    "easylab-web-table-rows-per-page",
];

export const keyPrefixes: readonly string[] = [
    "easylab-web-table-rows-per-page:",
    "easylab-web-table-column-widths:",
    "easylab-web-table-hidden-columns:",
    "easylab-web-table-column-order:",
    "easylab-web-list-default-filters:",
    "sidebar-group-",
];

export const maxPreferenceKeyLength = 100;
export const maxPreferenceValueBytes = 4 * 1024;

export const isSyncedPreferenceKey = (key: string): boolean =>
    key.length > 0 &&
    key.length <= maxPreferenceKeyLength &&
    (exactKeys.includes(key) || keyPrefixes.some((prefix) => key.length > prefix.length && key.startsWith(prefix)));

/** Il server rifiuta un valore sopra 4 KB (in byte, non in caratteri): inutile mandarlo. */
export const isSyncablePreferenceValue = (value: string): boolean =>
    new TextEncoder().encode(value).length <= maxPreferenceValueBytes;
