import { useStatusColors } from "@/components/status-colors-context";
import {
    interventionStateColorKeys,
    interventionStateLabels,
    interventionStatesFor,
    type InterventionState,
} from "@/lib/interventionStates";
import { resolveStatusColor, statusStyles } from "@/lib/statusColors";
import { cn } from "@/lib/utils";

type Props = {
    value: InterventionState;
    onValueChange: (value: InterventionState) => void;
    /** Con un contratto le scelte sono solo Aperto e «Completato (contratto)» (vedi `interventionStatesFor`). */
    hasContract: boolean;
    className?: string;
    /** L'`id` del gruppo, a cui si lega l'etichetta del campo. */
    id?: string;
};

/**
 * Lo stato di un intervento: una sola lista di radio, una voce per colore, con il pallino del
 * colore che quello stato ha in tabella, nel calendario e nella legenda (anche se
 * l'amministratore l'ha cambiato in Impostazioni > Tema). Sostituisce i due controlli di prima,
 * «Chiusura» e «Fattura emessa», che dicevano a pezzi quello che qui si sceglie in un colpo.
 */
const InterventionStateSelector = ({ value, onValueChange, hasContract, className, id }: Props) => {
    const { colors } = useStatusColors();

    return (
        <div id={id} role="radiogroup" aria-label="Stato" className={cn("grid gap-2", className)}>
            {interventionStatesFor(hasContract).map((state) => {
                const isSelected = value === state;
                const color = resolveStatusColor(colors, interventionStateColorKeys[state]) ?? "grey";

                return (
                    <button
                        key={state}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        data-state={isSelected ? "checked" : "unchecked"}
                        onClick={() => onValueChange(state)}
                        className={cn(
                            "flex cursor-pointer items-center gap-2.5 rounded-xl border-2 px-3 py-2 text-left focus-outline transition outline-none",
                            isSelected
                                ? "border-primary bg-primary/10 shadow-sm"
                                : "border-border bg-card hover:border-primary/40 hover:bg-muted/60"
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={cn("size-3 shrink-0 rounded-full", statusStyles[color].dot)}
                        />
                        <span className={cn("text-base font-medium text-foreground", isSelected && "font-semibold")}>
                            {interventionStateLabels[state]}
                        </span>
                    </button>
                );
            })}
        </div>
    );
};

export default InterventionStateSelector;
