import { addDaysToDay, dayToDate } from "@/lib/dayLabel";
import { formatDateISO } from "@/lib/utils";

/** I giorni qui sono sempre `AAAA-MM-GG`, come `interventionDate`. */

const mondayOf = (day: string) => addDaysToDay(day, -((dayToDate(day).getDay() + 6) % 7));

/** I giorni da disegnare: la settimana del giorno scelto, o le settimane intere che coprono il suo mese. */
export const visibleDays = (day: string, isMonth: boolean) => {
    if (!isMonth) {
        const monday = mondayOf(day);
        return Array.from({ length: 7 }, (_, index) => addDaysToDay(monday, index));
    }

    const date = dayToDate(day);
    const start = mondayOf(`${day.slice(0, 7)}-01`);
    const last = formatDateISO(new Date(date.getFullYear(), date.getMonth() + 1, 0));
    const days: string[] = [];

    for (let current = start; current <= last || days.length % 7 !== 0; current = addDaysToDay(current, 1)) {
        days.push(current);
    }

    return days;
};

/** Lo stesso giorno di un altro mese, o l'ultimo se non c'è (31 gennaio → 28 febbraio). */
export const shiftDayByMonths = (day: string, months: number) => {
    const date = dayToDate(day);
    const lastOfTarget = new Date(date.getFullYear(), date.getMonth() + months + 1, 0);

    return formatDateISO(
        new Date(lastOfTarget.getFullYear(), lastOfTarget.getMonth(), Math.min(date.getDate(), lastOfTarget.getDate()))
    );
};
