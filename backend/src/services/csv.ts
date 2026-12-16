type CsvColumn<TRow> = {
    header: string;
    value: (row: TRow) => string | number | boolean | Date | null | undefined;
    /**
     * Il valore è un codice o un numero di telefono, non una quantità: Excel deve leggerlo come
     * testo. Vedi `toTextCell`.
     */
    asText?: boolean;
};

type CsvOptions = {
    /**
     * Il fuso in cui scrivere le date-ora (`Date`). Senza, restano l'istante in UTC in formato
     * ISO. Con il fuso del laboratorio escono come `2026-09-22 00:30`, che Excel legge come data.
     */
    timeZone?: string;
};

/**
 * Punto e virgola, non la virgola dello standard: il file lo apre Excel con un doppio clic, e
 * Excel divide le colonne con il "separatore di elenco" delle impostazioni internazionali di
 * Windows, che in italiano è `;` (la virgola lì separa i decimali). Con la virgola ogni riga
 * finiva intera nella colonna A. LibreOffice e Google Fogli il separatore lo chiedono o lo
 * riconoscono all'importazione, quindi non ci perdono.
 */
const separator = ";";

// RFC 4180: un campo va tra virgolette solo se contiene il separatore, virgolette o un
// a-capo, e le virgolette al suo interno si raddoppiano. Tutto il resto esce così com'è.
const escapeCsvField = (raw: string): string => (/[";\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw);

/**
 * Excel e LibreOffice trattano come formula ogni cella che comincia con `=`, `+`, `-` o `@`
 * (e con tab o a-capo, che alcune versioni scartano prima di guardare il primo carattere), e
 * le virgolette RFC 4180 non lo impediscono: vengono tolte prima della valutazione. I testi
 * esportati li scrive chiunque abbia un account (note, nomi, descrizioni), mentre il file lo
 * apre di solito l'amministratore: una nota come `=HYPERLINK("https://…?d="&B2;"apri")`
 * spediva altrove il contenuto del foglio. Anche senza cattive intenzioni un telefono scritto
 * `+39 333 …` diventava una formula sbagliata al posto del numero.
 *
 * L'apostrofo davanti è la difesa raccomandata da OWASP: il foglio mostra il testo così
 * com'è, apostrofo compreso. Un numero scritto come testo (i prezzi `numeric` arrivano da
 * Postgres come stringhe, anche negativi) non è una formula e resta intatto, altrimenti
 * `-5.00` non sarebbe più sommabile.
 */
const formulaTriggerPattern = /^[=+\-@\t\r]/;
const plainNumberPattern = /^[+-]?\d+(?:\.\d+)?$/;

const neutralizeFormula = (text: string): string =>
    formulaTriggerPattern.test(text) && !plainNumberPattern.test(text) ? `'${text}` : text;

/**
 * Un telefono `0612345678` in una cella CSV diventa per Excel il numero 612345678 (lo zero
 * sparisce) e con la colonna stretta un cellulare si legge `3,33E+09`. Il CSV non ha un modo per
 * dire "questo è testo": l'unico che Excel, LibreOffice e Fogli Google rispettano tutti è la
 * formula costante `="0612345678"`, che vale il testo scritto tra le virgolette.
 *
 * È una formula, quindi vale solo per ciò che non può contenere altro: cifre, spazi, `+`, `-`,
 * parentesi e punti, mai virgolette né `=` interni. Tutto il resto passa dalla difesa
 * ordinaria di `neutralizeFormula`, che una formula vera la disarma.
 */
const phoneLikePattern = /^[\d\s+().-]+$/;

const toTextCell = (text: string): string => (phoneLikePattern.test(text) ? `="${text}"` : neutralizeFormula(text));

const dateTimeFormatters = new Map<string, Intl.DateTimeFormat>();

const getDateTimeFormatter = (timeZone: string) => {
    let formatter = dateTimeFormatters.get(timeZone);

    if (!formatter) {
        formatter = new Intl.DateTimeFormat("en-CA", {
            timeZone,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23",
        });
        dateTimeFormatters.set(timeZone, formatter);
    }

    return formatter;
};

const quarterHourMs = 15 * 60 * 1000;
const dayMs = 24 * 60 * 60 * 1000;
// Chiave `fuso|inizio del giorno UTC` → scarto, oppure null se quel giorno lo scarto cambia.
const dayOffsetCache = new Map<string, number | null>();
const quarterHourOffsetCache = new Map<string, number>();

/** Lo scarto del fuso all'istante dato, con `formatToParts`: preciso, ma circa 100 µs a chiamata. */
const measureOffsetMs = (instantMs: number, timeZone: string): number => {
    const parts = Object.fromEntries(
        getDateTimeFormatter(timeZone)
            .formatToParts(new Date(instantMs))
            .map((part) => [part.type, part.value])
    );
    const localAsUtc = Date.UTC(
        Number(parts.year),
        Number(parts.month) - 1,
        Number(parts.day),
        Number(parts.hour),
        Number(parts.minute)
    );

    return localAsUtc - Math.floor(instantMs / 60_000) * 60_000;
};

/**
 * Lo scarto del fuso dall'UTC, in millisecondi, per l'istante dato.
 *
 * `formatToParts` chiamato per ogni data teneva fermo il server per secondi su un export di
 * 20.000 clienti (stress test del 2026-12-16). Lo scarto cambia due volte l'anno: se è lo stesso
 * all'inizio di un giorno UTC e all'inizio del successivo, vale per tutto il giorno (nessun fuso
 * cambia ora due volte in un giorno). Solo nei giorni del cambio si scende al quarto d'ora, su cui
 * cadono tutti i cambi, anche nei fusi da :30 e :45. La cache resta fra un export e l'altro: cresce
 * di una voce per giorno distinto, qualche migliaio in dieci anni di dati.
 */
const timeZoneOffsetMs = (instantMs: number, timeZone: string): number => {
    const dayStart = Math.floor(instantMs / dayMs) * dayMs;
    const dayKey = `${timeZone}|${dayStart}`;
    let dayOffset = dayOffsetCache.get(dayKey);

    if (dayOffset === undefined) {
        const atStart = measureOffsetMs(dayStart, timeZone);
        dayOffset = atStart === measureOffsetMs(dayStart + dayMs, timeZone) ? atStart : null;
        dayOffsetCache.set(dayKey, dayOffset);
    }

    if (dayOffset !== null) {
        return dayOffset;
    }

    const bucketStart = Math.floor(instantMs / quarterHourMs) * quarterHourMs;
    const bucketKey = `${timeZone}|${bucketStart}`;
    let bucketOffset = quarterHourOffsetCache.get(bucketKey);

    if (bucketOffset === undefined) {
        bucketOffset = measureOffsetMs(bucketStart, timeZone);
        quarterHourOffsetCache.set(bucketKey, bucketOffset);
    }

    return bucketOffset;
};

const twoDigits = (value: number) => String(value).padStart(2, "0");

/** `2026-09-22 00:30` nel fuso dato: la data e l'ora che vede chi lavora nel laboratorio. */
const formatLocalDateTime = (value: Date, timeZone: string): string => {
    const local = new Date(value.getTime() + timeZoneOffsetMs(value.getTime(), timeZone));

    return (
        `${local.getUTCFullYear()}-${twoDigits(local.getUTCMonth() + 1)}-${twoDigits(local.getUTCDate())} ` +
        `${twoDigits(local.getUTCHours())}:${twoDigits(local.getUTCMinutes())}`
    );
};

const toCsvText = (
    value: string | number | boolean | Date | null | undefined,
    { asText, timeZone }: { asText?: boolean; timeZone?: string }
): string => {
    if (value == null) {
        return "";
    }

    if (value instanceof Date) {
        return timeZone ? formatLocalDateTime(value, timeZone) : value.toISOString();
    }

    if (typeof value === "boolean") {
        return value ? "Sì" : "No";
    }

    if (typeof value === "string") {
        return asText ? toTextCell(value) : neutralizeFormula(value);
    }

    return String(value);
};

/**
 * Il BOM UTF-8 in testa: senza, Excel su Windows (il caso d'uso qui, un laboratorio con
 * dati in italiano) apre il file assumendo la codifica del sistema e mostra gli accenti
 * come sequenze illeggibili. `\r\n` per lo stesso motivo, è quello che Excel si aspetta.
 */
const byteOrderMark = String.fromCharCode(0xfeff);

const toCsvLine = <TRow>(row: TRow, columns: CsvColumn<TRow>[], options: CsvOptions) =>
    columns
        .map((column) =>
            escapeCsvField(toCsvText(column.value(row), { asText: column.asText, timeZone: options.timeZone }))
        )
        .join(separator);

const headerLine = <TRow>(columns: CsvColumn<TRow>[]) =>
    columns.map((column) => escapeCsvField(column.header)).join(separator);

export const toCsv = <TRow>(rows: TRow[], columns: CsvColumn<TRow>[], options: CsvOptions = {}): string => {
    const lines = [headerLine(columns), ...rows.map((row) => toCsvLine(row, columns, options))];

    return `${byteOrderMark}${lines.join("\r\n")}\r\n`;
};

const csvChunkRows = 1000;

/**
 * Lo stesso file di `toCsv`, composto a blocchi di righe: fra un blocco e l'altro il thread torna
 * libero per le altre richieste. È quello che usano gli export: 20.000 righe in un colpo solo
 * erano centinaia di millisecondi in cui il server non rispondeva a nessuno.
 */
export const toCsvInChunks = async <TRow>(
    rows: TRow[],
    columns: CsvColumn<TRow>[],
    options: CsvOptions = {}
): Promise<string> => {
    const lines = [headerLine(columns)];

    for (let start = 0; start < rows.length; start += csvChunkRows) {
        if (start > 0) {
            await new Promise<void>((resolve) => setImmediate(resolve));
        }

        for (const row of rows.slice(start, start + csvChunkRows)) {
            lines.push(toCsvLine(row, columns, options));
        }
    }

    return `${byteOrderMark}${lines.join("\r\n")}\r\n`;
};
