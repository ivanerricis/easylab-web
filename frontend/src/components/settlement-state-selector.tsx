import { useStatusColors } from "@/components/status-colors-context";
import { interventionStateColorKeys, interventionStateLabels, type InterventionState } from "@/lib/interventionStates";
import { handleRadioGroupKeyDown, radioTabIndex } from "@/lib/radioGroup";
import { resolveStatusColor, statusStyles } from "@/lib/statusColors";
import { cn } from "@/lib/utils";

type Props = {
    value: InterventionState;
    onValueChange: (value: InterventionState) => void;
    /**
     * Le scelte: gli interventi passano `interventionStatesFor(hasContract)` (con un contratto solo
     * Aperto e «Completato (contratto)»), i report `reportStates`.
     */
    states: InterventionState[];
    className?: string;
    /** L'`id` del gruppo, a cui si lega l'etichetta del campo. */
    id?: string;
    /**
     * Pillole affiancate che vanno a capo, invece della colonna di righe alte: per il dialogo del
     * laboratorio, dove la colonna dello stato è stretta e la lista intera lo faceva scorrere.
     */
    compact?: boolean;
};

/**
 * Lo stato di un intervento o di un report: una sola lista di radio, una voce per colore, con il
 * pallino del colore che quello stato ha in tabella, nel calendario e nella legenda (anche se
 * l'amministratore l'ha cambiato in Impostazioni > Tema). Sostituisce i due controlli di prima,
 * «Chiusura» e «Fattura emessa», che dicevano a pezzi quello che qui si sceglie in un colpo. Gli
 * interventi e i report hanno gli stessi colori, quindi lo stesso selettore.
 */
const SettlementStateSelector = ({ value, onValueChange, states, className, id, compact = false }: Props) => {
    const { colors } = useStatusColors();

    return (
        <div
            id={id}
            role="radiogroup"
            aria-label="Stato"
            onKeyDown={handleRadioGroupKeyDown}
            className={cn(compact ? "flex flex-wrap gap-1.5" : "grid gap-2", className)}
        >
            {states.map((state, index) => {
                const isSelected = value === state;
                const color = resolveStatusColor(colors, interventionStateColorKeys[state]) ?? "grey";

                return (
                    <button
                        key={state}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        tabIndex={radioTabIndex(isSelected, states.includes(value), index)}
                        data-state={isSelected ? "checked" : "unchecked"}
                        onClick={() => onValueChange(state)}
                        className={cn(
                            "flex cursor-pointer items-center text-left focus-outline transition outline-none",
                            compact ? "gap-2 rounded-lg border-2 px-2.5 py-1" : "gap-2.5 rounded-xl border-2 px-3 py-2",
                            isSelected
                                ? "border-primary bg-primary/10 shadow-sm"
                                : "border-border bg-card hover:border-primary/40 hover:bg-muted/60"
                        )}
                    >
                        <span
                            aria-hidden="true"
                            className={cn(
                                "shrink-0 rounded-full",
                                compact ? "size-2.5" : "size-3",
                                statusStyles[color].dot
                            )}
                        />
                        <span
                            className={cn(
                                "font-medium text-foreground",
                                compact ? "text-sm" : "text-base",
                                isSelected && "font-semibold"
                            )}
                        >
                            {interventionStateLabels[state]}
                        </span>
                    </button>
                );
            })}
        </div>
    );
};

export default SettlementStateSelector;
