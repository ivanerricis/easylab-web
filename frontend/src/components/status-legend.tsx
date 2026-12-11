import { useStatusColors } from "@/components/status-colors-context";
import { statusStyles, type StatusKey } from "@/lib/statusColors";
import type { StatusLegendItem } from "@/lib/statusLegends";
import { cn } from "@/lib/utils";

type StatusLegendProps = {
    items: StatusLegendItem[];
    className?: string;
    /**
     * Con `onToggle` le voci diventano pulsanti che nascondono o mostrano le righe di quel colore
     * (il calendario degli interventi). Senza, la legenda è il semplice elenco delle tabelle.
     */
    onToggle?: (key: StatusKey) => void;
    /** Le voci spente: sbiadite e barrate, ma col pallino sempre visibile. */
    hiddenKeys?: readonly StatusKey[];
};

/**
 * La legenda dei colori delle righe: sempre visibile, in una riga sopra la paginazione o sotto la
 * tabella (vedi la prop `legend` di `TablePagination`). Il colore da solo non basta a dire cosa
 * significa, e il quarto (blu) non si indovina. I colori sono quelli scelti dall'amministratore.
 */
const StatusLegend = ({ items, className, onToggle, hiddenKeys = [] }: StatusLegendProps) => {
    const { colors } = useStatusColors();

    return (
        <ul
            aria-label="Legenda dei colori"
            className={cn("flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground", className)}
        >
            {items.map((item) => {
                const dot = (
                    <span
                        aria-hidden="true"
                        className={cn("size-2.5 shrink-0 rounded-full", statusStyles[colors[item.key]].dot)}
                    />
                );

                if (!onToggle) {
                    return (
                        <li key={item.key} className="flex items-center gap-1.5">
                            {dot}
                            {item.label}
                        </li>
                    );
                }

                const isHidden = hiddenKeys.includes(item.key);

                return (
                    <li key={item.key} className="flex">
                        {/* Il tocco sul telefono è alto 44px: la voce di testo da sola era un bersaglio di 16px. */}
                        <button
                            type="button"
                            aria-pressed={!isHidden}
                            onClick={() => onToggle(item.key)}
                            className="-mx-1.5 flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md px-1.5 focus-outline transition-colors hover:bg-accent hover:text-accent-foreground pointer-coarse:min-h-11"
                        >
                            {dot}
                            <span className={cn(isHidden && "line-through opacity-50")}>{item.label}</span>
                        </button>
                    </li>
                );
            })}
        </ul>
    );
};

export default StatusLegend;
