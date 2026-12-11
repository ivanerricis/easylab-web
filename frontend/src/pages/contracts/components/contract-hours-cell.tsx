import { formatHours, hoursUsageLevel, hoursUsagePercent, type HoursUsageLevel } from "@/lib/contracts";
import { cn } from "@/lib/utils";
import type { ContractDto } from "@/types/dtos";

/** Gli stessi colori di testo della barra nella scheda del contratto (`contract-hours-bar`). */
const textClassName: Record<HoursUsageLevel, string> = {
    ok: "text-foreground",
    warning: "text-status-yellow-foreground",
    exceeded: "text-status-red-foreground",
};

/**
 * Le ore usate in una riga dell'elenco contratti: "7 di 10 h", "12 h" se illimitate, "-" per il
 * noleggio. Le stesse soglie 80% e 100% della barra del dettaglio, ma il colore da solo non
 * basta (daltonismo, stampa): sopra soglia si aggiunge anche la parola.
 */
const ContractHoursCell = ({ hours }: { hours: ContractDto["hours"] }) => {
    if (!hours) {
        return "-";
    }

    const { usedHours, includedHours } = hours;

    if (includedHours === null) {
        return <span>{formatHours(usedHours)}</span>;
    }

    const level = hoursUsageLevel(hoursUsagePercent(usedHours, includedHours));
    const note = level === "exceeded" ? (usedHours > includedHours ? "superate" : "esaurite") : "in esaurimento";

    return (
        <span className={cn("font-medium", textClassName[level])}>
            {formatHours(usedHours)} di {formatHours(includedHours)}
            {level !== "ok" ? <span className="font-semibold"> · {note}</span> : null}
        </span>
    );
};

export default ContractHoursCell;
