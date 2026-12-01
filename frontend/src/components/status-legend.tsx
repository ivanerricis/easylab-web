import { useStatusColors } from "@/components/status-colors-context";
import { statusStyles } from "@/lib/statusColors";
import type { StatusLegendItem } from "@/lib/statusLegends";
import { cn } from "@/lib/utils";

/**
 * La legenda dei colori delle righe: sempre visibile, in una riga sopra la paginazione o sotto la
 * tabella (vedi la prop `legend` di `TablePagination`). Il colore da solo non basta a dire cosa
 * significa, e il quarto (blu) non si indovina. I colori sono quelli scelti dall'amministratore.
 */
const StatusLegend = ({ items, className }: { items: StatusLegendItem[]; className?: string }) => {
    const { colors } = useStatusColors();

    return (
        <ul
            aria-label="Legenda dei colori"
            className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}
        >
            {items.map((item) => (
                <li key={item.key} className="flex items-center gap-1.5">
                    <span
                        aria-hidden="true"
                        className={cn("size-2.5 shrink-0 rounded-full", statusStyles[colors[item.key]].dot)}
                    />
                    {item.label}
                </li>
            ))}
        </ul>
    );
};

export default StatusLegend;
