import { ApiError } from "./apiError";
import { createJsonSettingsStore } from "./jsonSettingsStore";

/**
 * I colori di stato delle righe (interventi, report, contratti), scelti dall'amministratore in
 * Impostazioni > Tema. Le chiavi sono i significati, non i colori: sono le stesse di
 * `frontend/src/lib/statusColors.ts`, che è l'altra metà di questo elenco.
 */
export const statusColorNames = ["red", "orange", "yellow", "green", "sky", "blue", "violet", "grey"] as const;

type StatusColorName = (typeof statusColorNames)[number];

export const statusColorKeys = [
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

type StatusColorKey = (typeof statusColorKeys)[number];

export type StatusColorsState = Record<StatusColorKey, StatusColorName>;

/** I colori di oggi: chi non ha mai scelto niente vede la stessa interfaccia di prima. */
export const defaultStatusColors: StatusColorsState = {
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

const isStatusColorName = (value: unknown): value is StatusColorName =>
    typeof value === "string" && (statusColorNames as readonly string[]).includes(value);

// Il file si può modificare a mano: una chiave mancante o un colore sconosciuto tornano al
// predefinito di quel significato, senza buttare via le altre scelte.
const sanitizeStatusColors = (input: Partial<StatusColorsState>): StatusColorsState => {
    const result = { ...defaultStatusColors };

    for (const key of statusColorKeys) {
        const value = input?.[key];

        if (isStatusColorName(value)) {
            result[key] = value;
        }
    }

    return result;
};

// Come per i log e «Da acquistare»: un file mancante non viene scritto, il predefinito vale
// finché nessuno lo cambia davvero.
const store = createJsonSettingsStore({
    fileName: "status-colors-settings.json",
    defaults: defaultStatusColors,
    sanitize: sanitizeStatusColors,
    persistDefaults: false,
});

export class StatusColorsError extends ApiError {}

export const getStatusColors = async (): Promise<StatusColorsState> => ({ ...(await store.load()) });

export const setStatusColors = async (input: Record<string, unknown>): Promise<StatusColorsState> => {
    const unknownKey = Object.keys(input).find((key) => !(statusColorKeys as readonly string[]).includes(key));
    const badEntry = Object.values(input).find((value) => !isStatusColorName(value));

    if (unknownKey || badEntry !== undefined) {
        throw new StatusColorsError("Colori di stato non validi", 400);
    }

    // La PUT manda l'insieme intero: quello che manca resta com'era.
    const next = sanitizeStatusColors({ ...(await store.load()), ...input } as Partial<StatusColorsState>);
    await store.save(next);

    return { ...next };
};
