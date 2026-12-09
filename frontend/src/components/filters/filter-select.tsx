import { cn } from "@/lib/utils";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useIsMobile } from "@/hooks/use-mobile";
import type { LucideIcon } from "lucide-react";

/**
 * Sotto questa larghezza le barre dei filtri non hanno spazio per tre o quattro menu a
 * tendina larghi: i trigger si riducono alla sola icona.
 *
 * Sta qui, e non nei singoli file dei filtri, perché prima era dichiarato tre volte con lo
 * stesso valore. Cambiarne una copia sola avrebbe fatto passare in modalità compatta le
 * barre di elenchi diversi a larghezze diverse — una differenza che si nota solo
 * ridimensionando la finestra, cioè quasi mai.
 */
export const FILTERS_COMPACT_BREAKPOINT = 640;

type FilterSelectOption<TValue extends string> = {
    value: TValue;
    label: string;
};

type FilterSelectProps<TValue extends string> = {
    value: TValue;
    onValueChange: (value: TValue) => void;
    options: FilterSelectOption<TValue>[];
    /** Testo del segnaposto e `aria-label` del trigger. */
    label: string;
    /** Mostrata al posto del testo quando la barra è in modalità compatta. */
    icon: LucideIcon;
    /**
     * Voce "nessun filtro" in cima all'elenco, con la sua etichetta ("Tutti gli stati",
     * "Tutti i report"): il valore corrispondente non sta negli `options`, che
     * elencano solo gli stati reali dell'entità.
     */
    allOption?: { value: TValue; label: string };
    /**
     * `toolbar` (il default) è la barra dei filtri delle liste: sotto `sm` si riduce all'icona.
     * `inline` è il filtro accanto alle tab nelle schede di cliente, collaboratore e tecnico:
     * lì il testo resta sempre, e su mobile il menu prende lo spazio che le tab lasciano. Prima
     * quelle schede avevano cinque `Select` scritti a mano con le stesse classi.
     * `sheet` è il menu a tutta larghezza dentro il pannello dei filtri su mobile: testo sempre
     * visibile, senza la riduzione all'icona della barra.
     */
    variant?: "toolbar" | "inline" | "sheet";
};

const FilterSelect = <TValue extends string>({
    value,
    onValueChange,
    options,
    label,
    icon: Icon,
    allOption,
    variant = "toolbar",
}: FilterSelectProps<TValue>) => {
    const isCompact = useIsMobile(FILTERS_COMPACT_BREAKPOINT) && variant === "toolbar";

    return (
        <Select value={value} onValueChange={(next) => onValueChange(next as TValue)}>
            {/* 40px come gli altri controlli della barra (vedi `SearchInput`). L'altezza di serie
                del trigger sta in `data-[size=default]:h-9`, che vince su un `h-10` semplice.
                La dimensione del testo è quella del trigger (come `Input`); solo `inline` la fissa
                a `text-sm` a ogni larghezza, perché sta accanto alle tab, che sono `text-sm`: prima
                era `text-lg`, e il menu sembrava più importante delle tab che filtra. */}
            <SelectTrigger
                className={
                    variant === "inline"
                        ? "min-w-0 flex-1 text-sm data-[size=default]:h-10 sm:w-56 sm:flex-none"
                        : variant === "sheet"
                          ? "w-full data-[size=default]:h-10"
                          : cn("w-auto data-[size=default]:h-10", isCompact && "px-2")
                }
                aria-label={label}
            >
                {isCompact ? (
                    <Icon className="size-4" />
                ) : variant === "toolbar" ? (
                    // Largo quanto la voce più lunga dell'elenco, non un `w-56` fisso: le voci
                    // invisibili, sovrapposte nella stessa cella della griglia, danno la larghezza
                    // al menu, così la scritta entra sempre e il menu non cambia misura quando si
                    // sceglie un'altra voce. Prima i 224px fissi di ogni menu non lasciavano stare
                    // i filtri di Interventi in una riga sola.
                    <span className="grid">
                        <span className="col-start-1 row-start-1 flex min-w-0">
                            <SelectValue placeholder={label} />
                        </span>
                        {[...(allOption ? [allOption] : []), ...options].map((option) => (
                            <span
                                key={option.value}
                                aria-hidden="true"
                                className="invisible col-start-1 row-start-1 h-0"
                            >
                                {option.label}
                            </span>
                        ))}
                    </span>
                ) : (
                    <SelectValue placeholder={label} />
                )}
            </SelectTrigger>
            <SelectContent position="popper">
                {allOption ? <SelectItem value={allOption.value}>{allOption.label}</SelectItem> : null}
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
};

export default FilterSelect;
