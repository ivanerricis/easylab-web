import FilterSelect from "@/components/filters/filter-select";
import MobileFiltersSheet, { MobileFilterField } from "@/components/filters/mobile-filters-sheet";
import { useStatusColors } from "@/components/status-colors-context";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { type CalendarTypeFilter, calendarTypeOptions } from "@/lib/calendarFilters";
import { statusStyles } from "@/lib/statusColors";
import { interventionLegend } from "@/lib/statusLegends";
import { cn } from "@/lib/utils";
import { ListFilter } from "lucide-react";
import type { CalendarFiltersState } from "../hooks/useCalendarFilters";

/**
 * I filtri del calendario nel pannello dal basso, per gli schermi stretti. Sta in un file suo perché la pagina «Oggi»
 * del telefono non deve caricare `react-big-calendar`.
 */
const CalendarFiltersSheet = ({ state }: { state: CalendarFiltersState }) => {
    const { colors: statusColors } = useStatusColors();
    const { filters, updateFilters, toggleHidden, resetFilters, canFilterMine, isMineActive, activeCount } = state;

    return (
        <MobileFiltersSheet activeCount={activeCount} onReset={resetFilters}>
            <MobileFilterField label="Stati da mostrare">
                <ul className="grid">
                    {interventionLegend.map((item) => {
                        const switchId = `calendar-state-${item.key}`;

                        return (
                            <li key={item.key} className="flex min-h-11 items-center justify-between gap-3">
                                <Label htmlFor={switchId} className="flex cursor-pointer items-center gap-2">
                                    <span
                                        aria-hidden="true"
                                        className={cn(
                                            "size-2.5 shrink-0 rounded-full",
                                            statusStyles[statusColors[item.key]].dot
                                        )}
                                    />
                                    {item.label}
                                </Label>
                                <Switch
                                    id={switchId}
                                    checked={!filters.hidden.includes(item.key)}
                                    onCheckedChange={() => toggleHidden(item.key)}
                                />
                            </li>
                        );
                    })}
                </ul>
            </MobileFilterField>
            <MobileFilterField label="Tipo">
                <FilterSelect<CalendarTypeFilter>
                    variant="sheet"
                    value={filters.type}
                    onValueChange={(type) => updateFilters({ ...filters, type })}
                    options={calendarTypeOptions}
                    allOption={{ value: "all", label: "Tutti i tipi" }}
                    label="Filtra per tipo"
                    icon={ListFilter}
                />
            </MobileFilterField>
            <div className="flex min-h-11 items-center justify-between gap-3">
                <Label htmlFor="calendar-mine-mobile" className="grid cursor-pointer gap-0.5">
                    Solo i miei
                    {!canFilterMine ? (
                        <span className="text-xs font-normal text-muted-foreground">
                            Il tuo account non è collegato a un collaboratore
                        </span>
                    ) : null}
                </Label>
                <Switch
                    id="calendar-mine-mobile"
                    checked={isMineActive}
                    disabled={!canFilterMine}
                    onCheckedChange={(checked) => updateFilters({ ...filters, mine: checked })}
                />
            </div>
        </MobileFiltersSheet>
    );
};

export default CalendarFiltersSheet;
