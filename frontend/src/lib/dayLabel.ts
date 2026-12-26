import { formatDateISO } from "@/lib/utils";

const longDay = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long" });
const longDayWithYear = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "long", year: "numeric" });
const shortDay = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short" });
const shortDayWithYear = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });

const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

/** Il giorno `AAAA-MM-GG` come data locale (a mezzogiorno: nessun cambio d'ora lo sposta). */
export const dayToDate = (day: string) => new Date(`${day}T12:00:00`);

/** Il giorno `AAAA-MM-GG` spostato di `days` giorni. */
export const addDaysToDay = (day: string, days: number) => {
    const date = dayToDate(day);
    date.setDate(date.getDate() + days);

    return formatDateISO(date);
};

/**
 * Un giorno come lo si dice a voce: «Oggi», «Ieri», «Domani», poi «Giovedì 24 dicembre» (con l'anno al
 * posto del giorno della settimana se non è quello in corso). `short` per le righe strette: «24 dic».
 */
export const formatDayLabel = (day: string, style: "long" | "short" = "long", now: Date = new Date()) => {
    const today = formatDateISO(now);

    if (day === today) {
        return "Oggi";
    }

    if (day === addDaysToDay(today, -1)) {
        return "Ieri";
    }

    if (day === addDaysToDay(today, 1)) {
        return "Domani";
    }

    const date = dayToDate(day);

    if (Number.isNaN(date.getTime())) {
        return "-";
    }

    const isThisYear = date.getFullYear() === now.getFullYear();

    if (style === "short") {
        return (isThisYear ? shortDay : shortDayWithYear).format(date);
    }

    return capitalize((isThisYear ? longDay : longDayWithYear).format(date));
};
