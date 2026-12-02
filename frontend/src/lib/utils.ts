import { clsx, type ClassValue } from "clsx";
import { toast } from "sonner";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}

export function openPrintWindow(url: string) {
    // "noopener"/"noreferrer" as window features make window.open() always return null,
    // even when the popup opens fine, so that can't be used to detect real blocking.
    const printWindow = window.open(url, "_blank");

    if (!printWindow) {
        toast.error("Popup bloccato dal browser. Consenti i popup per aprire la stampa.");
        return null;
    }

    printWindow.opener = null;
    return printWindow;
}

/**
 * I formattatori si creano una volta sola, non a ogni chiamata: costruirne uno costa molto più
 * che usarlo, e le tabelle ne chiamano uno per cella a ogni render (con "Tutte", migliaia). Il
 * fuso è quello del dispositivo (CHANGELOG del 2026-09-15), che per una pagina aperta non cambia.
 */
const dateTimeFormatter = new Intl.DateTimeFormat("it-IT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
});
const dateFormatter = new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric" });
/** Solo l'ora, "10:30": lo usano la cella data-ora delle tabelle e il riquadro degli aggiornamenti. */
export const timeFormatter = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });
/**
 * `useGrouping: "always"`: in it-IT il separatore delle migliaia, per default, compare solo da
 * cinque cifre in su ("1234,00 €" ma "12.345,00 €"), e in una colonna di importi 1.600,00 e
 * 12.345,00 sarebbero scritti con due convenzioni diverse. Con "always" anche i quattro cifre
 * diventano "1.600,00 €". Esportato perché lo usano anche i contratti.
 */
export const euroFormatter = new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: "always",
});
const fileSizeFormatter = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 1 });

const formatDateWith = (formatter: Intl.DateTimeFormat, value: string | Date | null | undefined) => {
    if (!value) {
        return "-";
    }

    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }

    return formatter.format(date);
};

export function formatDateTime(value: string | Date | null | undefined) {
    return formatDateWith(dateTimeFormatter, value);
}

/**
 * Accetta anche una `Date` già in mano (non solo la stringa ISO che arriva dal server): serve a
 * `DatePickerField`, che ha la `Date` scelta nel calendario e prima costruiva un
 * `Intl.DateTimeFormat` identico a ogni render solo per non convertirla in stringa.
 */
export function formatDate(value: string | Date | null | undefined) {
    return formatDateWith(dateFormatter, (typeof value === "string" && parseLocalDay(value)) || value);
}

/**
 * Una data solo-giorno ("2026-09-28", come `interventionDate`) letta come mezzanotte *locale*.
 *
 * `new Date("2026-09-28")` la legge invece come mezzanotte UTC: su un dispositivo con un fuso a
 * ovest di Greenwich (un telefono rimasto sull'ora di un viaggio, un browser in UTC-x) diventava
 * il 27 alle 20:00 locali, e la scheda dell'intervento mostrava il giorno prima. Stessa lettura
 * di `parseDateValue` in `date-picker-field.tsx`, che non si può importare da qui: quel file
 * importa già `formatDate`, e un modulo di utilità non deve dipendere da un componente.
 * Solo la forma esatta `AAAA-MM-GG`: una data con l'ora ("…T10:00:00Z") è un istante preciso e
 * resta a `new Date`.
 */
const parseLocalDay = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

    if (!match) {
        return undefined;
    }

    const [, year, month, day] = match.map(Number);
    const date = new Date(year, month - 1, day);

    // "2026-02-31" non esiste: `new Date(2026, 1, 31)` (e lo stesso `new Date("2026-02-31")`)
    // lo farebbe scivolare al 3 marzo. Una data non valida fa scrivere "-" a `formatDateWith`.
    return date.getMonth() === month - 1 ? date : new Date(Number.NaN);
};

/**
 * "5 minuti fa", "2 giorni fa": la distanza da adesso, per i dati in cui conta quanto sono
 * recenti più della data esatta (l'ultimo utilizzo di una sessione, per esempio). Sotto il
 * minuto non si scrive "0 minuti fa" ma "adesso", e le date future — orologi non allineati
 * fra browser e server — si appiattiscono lì invece di diventare "fra 3 secondi".
 */
export function formatRelativeTime(value: string | null | undefined, now: Date = new Date()) {
    if (!value) {
        return "-";
    }

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return "-";
    }

    const elapsedSeconds = Math.round((now.getTime() - date.getTime()) / 1000);
    if (elapsedSeconds < 60) {
        return "adesso";
    }

    const formatter = new Intl.RelativeTimeFormat("it-IT", { numeric: "always" });
    const steps: [Intl.RelativeTimeFormatUnit, number][] = [
        ["minute", 60],
        ["hour", 60 * 60],
        ["day", 24 * 60 * 60],
        ["month", 30 * 24 * 60 * 60],
        ["year", 365 * 24 * 60 * 60],
    ];

    let [unit, seconds] = steps[0];
    for (const [stepUnit, stepSeconds] of steps) {
        if (elapsedSeconds >= stepSeconds) {
            [unit, seconds] = [stepUnit, stepSeconds];
        }
    }

    return formatter.format(-Math.floor(elapsedSeconds / seconds), unit);
}

/** "Sì"/"No" per i campi booleani mostrati come testo (spunte della scheda report, fatturazione). */
export const formatYesNo = (value: boolean) => (value ? "Sì" : "No");

export function formatFileSize(sizeBytes: number) {
    if (sizeBytes < 1024) {
        return `${sizeBytes} B`;
    }

    // Virgola decimale all'italiana ("1,5 MB"), come gli importi; "5 MB" e non "5,0 MB" quando
    // il decimale è zero.
    if (sizeBytes < 1024 * 1024) {
        return `${fileSizeFormatter.format(sizeBytes / 1024)} KB`;
    }

    // I dischi del server si contano in GB: senza, 200 GB si leggerebbero "204.800 MB".
    if (sizeBytes < 1024 * 1024 * 1024) {
        return `${fileSizeFormatter.format(sizeBytes / (1024 * 1024))} MB`;
    }

    return `${fileSizeFormatter.format(sizeBytes / (1024 * 1024 * 1024))} GB`;
}

export function formatEuro(value: number | null | undefined) {
    const amount = typeof value === "number" && Number.isFinite(value) ? value : 0;

    return euroFormatter.format(amount);
}

/** "AAAA-MM-GG" locale (non UTC): la forma che il backend si aspetta per le date-solo-giorno. */
export function formatDateISO(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

/**
 * La stessa regola che il browser applica a `type="email"` (è l'espressione dello standard
 * HTML). Con la validazione nativa spenta nei dialoghi (vedi `CustomDialog`), il controllo va
 * fatto a mano, e l'errore risultante va sotto il campo come gli altri. Prima due punti del
 * codice (il cliente e le impostazioni email) avevano ciascuno la propria regex, e quella delle
 * impostazioni email era più permissiva: un indirizzo poteva essere accettato in un form e
 * rifiutato nell'altro.
 */
const emailPattern =
    /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

export function isValidEmail(value: string): boolean {
    return emailPattern.test(value);
}

/**
 * Il tasto che accompagna le scorciatoie, scritto come lo scriverebbe chi sta davanti allo
 * schermo: ⌘ sui Mac, Ctrl altrove. Sta qui perché lo leggono sia la ricerca globale sia
 * l'elenco delle scorciatoie, e due copie del controllo avevano già preso strade diverse.
 */
export const isMacLike = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.userAgent);
export const modifierKey = isMacLike ? "⌘" : "Ctrl";

/**
 * Il campo facoltativo di un form: la casella vuota diventa `null`, non la stringa "".
 *
 * Le API distinguono i due casi — `null` è "non compilato", `""` sarebbe un valore vero e
 * proprio — e ogni pagina lo riscriveva a mano come
 * `String(values.x).trim() === "" ? null : String(values.x).trim()`, con il `trim` ripetuto
 * due volte e il nome del campo scritto tre.
 */
export function trimOrNull(value: string) {
    return value.trim() || null;
}
