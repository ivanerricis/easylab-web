import { phonePanelClassName } from "@/components/phone/phone-detail";
import { Button } from "@/components/ui/button";
import { addDaysToDay, dayToDate } from "@/lib/dayLabel";
import { cn, formatDateISO } from "@/lib/utils";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { shiftDayByMonths, visibleDays } from "./phoneCalendarDays";

const monthFormatter = new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" });
const fullDayFormatter = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long" });
const weekdays = ["L", "M", "M", "G", "V", "S", "D"];

export type DayCount = { total: number; open: number };

type PhoneWeekCalendarProps = {
    selectedDay: string;
    isMonth: boolean;
    counts: ReadonlyMap<string, DayCount>;
    /** Il pulsante «Filtri», in fondo alla riga del mese. */
    filters: ReactNode;
    onSelectDay: (day: string) => void;
    onToggleMonth: () => void;
};

const dayAccessibleLabel = (day: string, count: DayCount | undefined) => {
    const label = fullDayFormatter.format(dayToDate(day));

    if (!count) {
        return label;
    }

    return `${label}, ${count.total === 1 ? "1 intervento" : `${count.total} interventi`}`;
};

/**
 * Il calendario del telefono: una striscia con la settimana, che si apre sul mese intero. I giorni con interventi
 * hanno un punto, rosso se ce n'è ancora uno aperto. La griglia del desktop su 390px aveva celle da 50px con dentro
 * scritte troncate: qui si tocca un giorno e i suoi interventi si leggono sotto, per intero.
 */
const PhoneWeekCalendar = ({
    selectedDay,
    isMonth,
    counts,
    filters,
    onSelectDay,
    onToggleMonth,
}: PhoneWeekCalendarProps) => {
    const today = formatDateISO(new Date());
    const month = monthFormatter.format(dayToDate(selectedDay));
    const shift = (direction: -1 | 1) =>
        onSelectDay(isMonth ? shiftDayByMonths(selectedDay, direction) : addDaysToDay(selectedDay, 7 * direction));

    return (
        <section aria-label="Calendario">
            <div className="mb-1.5 flex items-center gap-1 pl-0.5">
                <h2 className="mr-auto text-sm font-medium text-muted-foreground" aria-live="polite">
                    {month.charAt(0).toUpperCase() + month.slice(1)}
                </h2>
                {selectedDay === today ? null : (
                    // Scritto corto: accanto ci sono il mese e «Filtri», e a 320px «Torna a oggi» non ci sta.
                    <Button
                        variant="ghost"
                        className="h-10 text-primary-text"
                        aria-label="Torna a oggi"
                        onClick={() => onSelectDay(today)}
                    >
                        Oggi
                    </Button>
                )}
                {filters}
            </div>
            <div className={cn(phonePanelClassName, "px-1.5 pt-2")}>
                <div aria-hidden="true" className="grid grid-cols-7 text-center text-xs text-muted-foreground">
                    {weekdays.map((weekday, index) => (
                        <span key={index}>{weekday}</span>
                    ))}
                </div>
                <div className="grid grid-cols-7">
                    {visibleDays(selectedDay, isMonth).map((day) => {
                        const isSelected = day === selectedDay;
                        const count = counts.get(day);

                        return (
                            <button
                                key={day}
                                type="button"
                                aria-label={dayAccessibleLabel(day, count)}
                                aria-pressed={isSelected}
                                aria-current={day === today ? "date" : undefined}
                                onClick={() => onSelectDay(day)}
                                className={cn(
                                    "flex h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl text-base font-semibold tabular-nums focus-outline outline-none",
                                    isSelected
                                        ? "bg-primary text-primary-foreground"
                                        : cn(
                                              "active:bg-muted",
                                              day === today && "text-primary-text",
                                              isMonth &&
                                                  day.slice(0, 7) !== selectedDay.slice(0, 7) &&
                                                  "font-normal text-muted-foreground"
                                          )
                                )}
                            >
                                {Number(day.slice(8))}
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "size-1.5 rounded-full",
                                        !count && "invisible",
                                        isSelected
                                            ? "bg-primary-foreground"
                                            : count?.open
                                              ? "bg-status-red"
                                              : "bg-muted-foreground/60"
                                    )}
                                />
                            </button>
                        );
                    })}
                </div>
                <div className="mt-1.5 flex items-center justify-between border-t">
                    <Button
                        variant="ghost"
                        size="icon-lg"
                        className="text-primary-text"
                        aria-label={isMonth ? "Mese precedente" : "Settimana precedente"}
                        onClick={() => shift(-1)}
                    >
                        <ChevronLeft className="size-5" />
                    </Button>
                    <Button
                        variant="ghost"
                        className="flex-1 text-primary-text"
                        aria-expanded={isMonth}
                        onClick={onToggleMonth}
                    >
                        {isMonth ? "Mostra la settimana" : "Mostra il mese"}
                    </Button>
                    <Button
                        variant="ghost"
                        size="icon-lg"
                        className="text-primary-text"
                        aria-label={isMonth ? "Mese successivo" : "Settimana successiva"}
                        onClick={() => shift(1)}
                    >
                        <ChevronRight className="size-5" />
                    </Button>
                </div>
            </div>
        </section>
    );
};

export default PhoneWeekCalendar;
