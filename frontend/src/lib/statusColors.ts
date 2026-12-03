/**
 * La tavolozza dei colori di stato: otto colori fissi, gli stessi nomi di `data-status-color` sulle
 * righe della tabella e dei token `--status-*` di `index.css`. L'amministratore sceglie quale
 * colore ha ogni significato (Impostazioni > Tema); i colori in sé non si possono cambiare.
 */
export const statusColorNames = ["red", "orange", "yellow", "green", "sky", "blue", "violet", "grey"] as const;

export type StatusColor = (typeof statusColorNames)[number];

/** Il nome del colore in italiano, per le etichette dei pallini nelle impostazioni. */
export const statusColorLabels: Record<StatusColor, string> = {
    red: "Rosso",
    orange: "Arancione",
    yellow: "Giallo",
    green: "Verde",
    sky: "Azzurro",
    blue: "Blu",
    violet: "Viola",
    grey: "Grigio",
};

/**
 * I significati che hanno un colore: le funzioni `getInterventionRowColor`, `reportStatusColor` e
 * `contractStatusColor` restituiscono una di queste chiavi, non un colore. Lo stesso elenco è nel
 * backend (`backend/src/services/statusColors.ts`).
 */
export const statusKeys = [
    "intervention.unpaid",
    "intervention.paidNoInvoice",
    "intervention.toInvoice",
    "intervention.invoiced",
    "intervention.notDue",
    "intervention.contract",
    "report.open",
    "report.closed",
    "contract.active",
    "contract.draft",
    "contract.ended",
] as const;

export type StatusKey = (typeof statusKeys)[number];

export type StatusColorMap = Record<StatusKey, StatusColor>;

/** I colori di oggi: valgono finché l'amministratore non sceglie diversamente. */
export const defaultStatusColors: StatusColorMap = {
    "intervention.unpaid": "red",
    "intervention.paidNoInvoice": "blue",
    "intervention.toInvoice": "yellow",
    "intervention.invoiced": "green",
    "intervention.notDue": "grey",
    "intervention.contract": "violet",
    "report.open": "red",
    "report.closed": "green",
    "contract.active": "green",
    "contract.draft": "yellow",
    "contract.ended": "red",
};

export const isStatusColor = (value: string | undefined): value is StatusColor =>
    value !== undefined && (statusColorNames as readonly string[]).includes(value);

export const isStatusKey = (value: string | undefined): value is StatusKey =>
    value !== undefined && (statusKeys as readonly string[]).includes(value);

/**
 * Dal valore di una funzione di colore al colore da disegnare: un significato passa dalla scelta
 * dell'amministratore, un colore semplice (le righe in rosso di utenti disattivati e registro) resta com'è.
 */
export const resolveStatusColor = (colors: StatusColorMap, value: string | undefined): StatusColor | undefined => {
    if (isStatusKey(value)) {
        return colors[value];
    }

    return isStatusColor(value) ? value : undefined;
};

/** Completa quel che arriva dal server: una chiave mancante o un colore ignoto tornano al predefinito. */
export const toStatusColorMap = (input: Partial<Record<string, string>> | null | undefined): StatusColorMap => {
    const map = { ...defaultStatusColors };

    for (const key of statusKeys) {
        const value = input?.[key];

        if (isStatusColor(value)) {
            map[key] = value;
        }
    }

    return map;
};

type StatusStyle = { stripe: string; badge: string; dot: string };

/**
 * Le classi di ciascun colore, tutte sui token `--status-*` di `index.css`. Prima le schede di
 * report e intervento e il popover del calendario avevano ciascuno la sua mappa con colori
 * Tailwind grezzi (emerald/amber/rose da una parte, green/yellow/red dall'altra): una modifica ai
 * token, come la correzione del contrasto in BACKLOG, non li avrebbe raggiunti.
 */
export const statusStyles: Record<StatusColor, StatusStyle> = {
    red: {
        stripe: "bg-status-red",
        badge: "bg-status-red/12 text-status-red-foreground ring-status-red/25",
        dot: "bg-status-red",
    },
    orange: {
        stripe: "bg-status-orange",
        badge: "bg-status-orange/12 text-status-orange-foreground ring-status-orange/25",
        dot: "bg-status-orange",
    },
    yellow: {
        stripe: "bg-status-yellow",
        badge: "bg-status-yellow/15 text-status-yellow-foreground ring-status-yellow/35",
        dot: "bg-status-yellow",
    },
    green: {
        stripe: "bg-status-green",
        badge: "bg-status-green/12 text-status-green-foreground ring-status-green/25",
        dot: "bg-status-green",
    },
    sky: {
        stripe: "bg-status-sky",
        badge: "bg-status-sky/12 text-status-sky-foreground ring-status-sky/25",
        dot: "bg-status-sky",
    },
    blue: {
        stripe: "bg-status-blue",
        badge: "bg-status-blue/12 text-status-blue-foreground ring-status-blue/25",
        dot: "bg-status-blue",
    },
    violet: {
        stripe: "bg-status-violet",
        badge: "bg-status-violet/12 text-status-violet-foreground ring-status-violet/25",
        dot: "bg-status-violet",
    },
    grey: {
        stripe: "bg-status-grey",
        badge: "bg-status-grey/12 text-status-grey-foreground ring-status-grey/25",
        dot: "bg-status-grey",
    },
};
