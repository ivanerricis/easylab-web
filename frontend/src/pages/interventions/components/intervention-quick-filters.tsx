import { cn } from "@/lib/utils";
import type { InterventionStatusFilter, InterventionTypeFilter } from "./types";

type QuickFilter = { label: string; type: InterventionTypeFilter; status: InterventionStatusFilter };

const quickFilters: QuickFilter[] = [
    { label: "Aperti", type: "all", status: "open" },
    { label: "Laboratorio", type: "lab", status: "open" },
    { label: "Da fatturare", type: "all", status: "to_invoice" },
    { label: "Tutti", type: "all", status: "all" },
];

type InterventionQuickFiltersProps = {
    type: InterventionTypeFilter;
    status: InterventionStatusFilter;
    /** Quanti interventi trova la scelta attiva; `undefined` finché non si sa, o con una ricerca in corso. */
    count?: number;
    onSelect: (filter: Pick<QuickFilter, "type" | "status">) => void;
};

/**
 * Le quattro viste più usate, a portata di pollice sotto la ricerca del telefono. Cambiano solo tipo e
 * stato: ricerca, date e «I miei» restano quelli scelti. Una combinazione fatta dal pannello «Filtri» che non è
 * fra queste le lascia tutte spente.
 */
const InterventionQuickFilters = ({ type, status, count, onSelect }: InterventionQuickFiltersProps) => (
    // I margini negativi portano la riga fino ai bordi dello schermo, dove scorre senza tagliarsi prima.
    <div
        role="group"
        aria-label="Filtri rapidi"
        className="-mx-3 flex [scrollbar-width:none] gap-1.5 overflow-x-auto px-3 py-0.5 sm:hidden [&::-webkit-scrollbar]:hidden"
    >
        {quickFilters.map((filter) => {
            const isActive = filter.type === type && filter.status === status;

            return (
                <button
                    key={filter.label}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => onSelect({ type: filter.type, status: filter.status })}
                    className={cn(
                        "h-11 shrink-0 cursor-pointer rounded-(--radius-pill) border px-3 text-sm font-medium focus-outline outline-none",
                        isActive ? "border-primary bg-primary text-primary-foreground" : "bg-card active:bg-muted"
                    )}
                >
                    {filter.label}
                    {isActive && count !== undefined ? <span className="tabular-nums"> {count}</span> : null}
                </button>
            );
        })}
    </div>
);

export default InterventionQuickFilters;
