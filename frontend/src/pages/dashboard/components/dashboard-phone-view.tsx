import EntityCardList from "@/components/entity-card-list";
import { phonePanelClassName } from "@/components/phone/phone-detail";
import { PhoneRowButton, PhoneRowLink } from "@/components/phone/phone-row";
import type { RowAction } from "@/components/row-actions";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
import { formatDayLabel } from "@/lib/dayLabel";
import { entityPaths } from "@/lib/entityPaths";
import { getInterventionRowColor } from "@/lib/interventions";
import { interventionOfDayPhoneCard } from "@/lib/phoneCards";
import { cn, formatDateISO } from "@/lib/utils";
import CalendarFiltersSheet from "@/pages/calendar/components/calendar-filters-sheet";
import { useCalendarFilters } from "@/pages/calendar/hooks/useCalendarFilters";
import type { CalendarRange, InterventionCalendarEvent } from "@/pages/calendar/hooks/useCalendarInterventions";
import { interventionColumns } from "@/pages/interventions/components/intervention-columns";
import type { InterventionDto } from "@/types/dtos";
import { ChevronRight, Euro, FlaskConical, HardHat, ReceiptText, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import PhoneWeekCalendar, { type DayCount } from "./phone-week-calendar";
import { visibleDays } from "./phoneCalendarDays";

export type DashboardFollowUp = { label: string; count: string; to: string; kind: "lab" | "invoice" | "open" };

const followUpIcons: Record<DashboardFollowUp["kind"], LucideIcon> = {
    lab: FlaskConical,
    invoice: ReceiptText,
    open: HardHat,
};

/** Della tabella interventi qui serve solo lo stato: il resto lo dice la scheda corta. */
const statusColumns = interventionColumns.filter((column) => column.key === "status");

const chevron = <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />;

type DashboardPhoneViewProps = {
    events: InterventionCalendarEvent[];
    isLoading: boolean;
    loadError: string | null;
    onRangeChange: (range: CalendarRange) => void;
    onReload: () => Promise<unknown>;
    /** Dalla pagina, che ne tiene i dialoghi: qui si perderebbero ruotando il telefono. */
    getRowActions: (row: InterventionDto) => RowAction[];
    followUps: DashboardFollowUp[];
    /** La finestra degli incassi, la stessa della card del desktop. */
    revenueDialogContent: ReactNode;
};

/**
 * La pagina iniziale sul telefono: la settimana, gli interventi del giorno toccato (si apre su oggi) e i numeri da
 * seguire. Dati e caricamenti sono quelli della dashboard (`DashboardPage`); qui cambia solo la forma.
 */
const DashboardPhoneView = ({
    events,
    isLoading,
    loadError,
    onRangeChange,
    onReload,
    getRowActions,
    followUps,
    revenueDialogContent,
}: DashboardPhoneViewProps) => {
    const navigate = useNavigate();
    const [selectedDay, setSelectedDay] = useState(() => formatDateISO(new Date()));
    const [isMonth, setIsMonth] = useState(false);

    // Gli stessi filtri del calendario del desktop. Toccano giorni ed elenco, non i numeri di «Da seguire».
    const filtersState = useCalendarFilters(events);
    const { visibleEvents } = filtersState;

    const days = visibleDays(selectedDay, isMonth);
    const from = days[0];
    const to = days[days.length - 1];

    useEffect(() => {
        onRangeChange({ from, to });
    }, [from, to, onRangeChange]);

    const byDay = useMemo(() => {
        const grouped = new Map<string, InterventionDto[]>();

        for (const { resource } of visibleEvents) {
            grouped.set(resource.interventionDate, [...(grouped.get(resource.interventionDate) ?? []), resource]);
        }

        for (const rows of grouped.values()) {
            // In ordine di orario; chi non ne ha (laboratorio, consegne) in fondo.
            rows.sort((a, b) => (a.startTime ?? "99").localeCompare(b.startTime ?? "99") || a.id - b.id);
        }

        return grouped;
    }, [visibleEvents]);

    const counts = useMemo(
        () =>
            new Map<string, DayCount>(
                [...byDay].map(([day, rows]) => [
                    day,
                    { total: rows.length, open: rows.filter((row) => row.settlement === null).length },
                ])
            ),
        [byDay]
    );

    const rows = byDay.get(selectedDay) ?? [];
    // I filtri salvati al computer valgono anche qui: un giorno svuotato da loro non deve sembrare libero.
    const hiddenCount = events.filter(({ resource }) => resource.interventionDate === selectedDay).length - rows.length;
    const dayLabel = formatDayLabel(selectedDay);
    const dayTitle =
        rows.length === 0
            ? dayLabel
            : `${dayLabel} · ${rows.length === 1 ? "1 intervento" : `${rows.length} interventi`}`;

    return (
        <>
            <PhoneWeekCalendar
                selectedDay={selectedDay}
                isMonth={isMonth}
                counts={counts}
                filters={<CalendarFiltersSheet state={filtersState} />}
                onSelectDay={setSelectedDay}
                onToggleMonth={() => setIsMonth((previous) => !previous)}
            />

            <section aria-label={dayTitle}>
                {rows.length === 0 ? (
                    <h2 className="mb-1.5 px-0.5 text-sm font-medium text-muted-foreground">{dayTitle}</h2>
                ) : null}
                <EntityCardList
                    className={rows.length === 0 && !isLoading ? cn(phonePanelClassName, "py-5") : undefined}
                    columns={statusColumns}
                    rows={rows}
                    getRowKey={(row) => row.id}
                    getStatusColor={(row) => getInterventionRowColor(row)}
                    phoneCard={interventionOfDayPhoneCard}
                    getGroupLabel={() => dayTitle}
                    getRowActions={getRowActions}
                    onRowOpen={(row) => void navigate(entityPaths.intervention(row.id))}
                    emptyMessage={
                        hiddenCount === 0
                            ? "Nessun intervento in questo giorno."
                            : hiddenCount === 1
                              ? "1 intervento nascosto dai filtri."
                              : `${hiddenCount} interventi nascosti dai filtri.`
                    }
                    loadError={loadError}
                    onRetry={() => void onReload()}
                    // Il giorno di una settimana ancora da caricare non è «vuoto»: scheletro finché non arriva.
                    isInitialLoading={isLoading && rows.length === 0}
                    skeletonCardCount={0}
                />
            </section>

            <section>
                <h2 className="mb-1.5 px-0.5 text-sm font-medium text-muted-foreground">Da seguire</h2>
                <div className={cn(phonePanelClassName, "divide-y px-2")}>
                    {followUps.map(({ label, count, to: path, kind }) => (
                        <PhoneRowLink
                            key={kind}
                            to={path}
                            icon={followUpIcons[kind]}
                            trailing={
                                <>
                                    <b className="tabular-nums">{count}</b>
                                    {chevron}
                                </>
                            }
                        >
                            {label}
                        </PhoneRowLink>
                    ))}
                    <Dialog>
                        <DialogTrigger asChild>
                            <PhoneRowButton
                                icon={Euro}
                                trailing={
                                    <>
                                        <b aria-hidden="true">••••</b>
                                        <span className="sr-only">Importo nascosto, tocca per visualizzarlo</span>
                                        {chevron}
                                    </>
                                }
                            >
                                Incassi del mese
                            </PhoneRowButton>
                        </DialogTrigger>
                        {revenueDialogContent}
                    </Dialog>
                </div>
            </section>
        </>
    );
};

export default DashboardPhoneView;
