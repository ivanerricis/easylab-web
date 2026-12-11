import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import DatePickerField from "@/components/date-picker-field";
import { FilterX } from "lucide-react";

type DateRangeFilterProps = {
    dateFrom: string | undefined;
    onDateFromChange: (value: string | undefined) => void;
    dateTo: string | undefined;
    onDateToChange: (value: string | undefined) => void;
    /**
     * Azzera entrambe le date in un colpo solo. Non basta chiamare `onDateFromChange` e
     * `onDateToChange` in sequenza: in Report e Interventi entrambi scrivono nello stesso
     * `URLSearchParams` tramite `updateParams`, e due chiamate sincrone nello stesso gestore
     * leggono entrambe l'indirizzo di partenza — l'ultima vince e riscrive da sola quella
     * precedente, così "Pulisci date" toglieva solo la data di fine.
     */
    onClearDates: () => void;
    /**
     * `inline` (il default) sono i due campi in barra, con il trattino in mezzo. `stacked` è per
     * il pannello dei filtri su mobile: due colonne uguali con l'etichetta "Da"/"A" sopra, che
     * occupano una riga sola invece di due.
     */
    layout?: "inline" | "stacked";
    /**
     * Le etichette visibili dei due campi nel layout `stacked` (di serie "Da" e "A"). In
     * Esportazione diventano "Dal"/"Al", e fanno da etichette della riga di filtri insieme a
     * "Stato" e "Tipo". Il nome accessibile resta "Data di inizio"/"Data di fine".
     */
    stackedLabels?: { from: string; to: string };
    /**
     * Segnaposto e nome accessibile dei due campi (di serie "Data inizio"/"Data di inizio" e
     * "Data fine"/"Data di fine"). Servono a chi filtra su una data precisa: in Interventi il
     * filtro lavora sulla data di creazione, e accanto alla colonna "Data/Orario" "Data inizio"
     * faceva credere che fosse quella.
     */
    fieldLabels?: { fromPlaceholder: string; fromAriaLabel: string; toPlaceholder: string; toAriaLabel: string };
};

const defaultFieldLabels = {
    fromPlaceholder: "Data inizio",
    fromAriaLabel: "Data di inizio",
    toPlaceholder: "Data fine",
    toAriaLabel: "Data di fine",
};

/**
 * Intervallo di date per filtrare un elenco, con il pulsante che lo azzera.
 *
 * Il vincolo "inizio ≤ fine" è espresso con `max`/`min` incrociati fra i due campi, così è
 * il calendario stesso a impedire la combinazione impossibile (i giorni fuori restano grigi)
 * invece di segnalarla dopo. Il calendario è `DatePickerField`, lo stesso dei dialoghi: prima
 * era il campo data nativo, che apriva il calendario del browser, diverso da quello dell'app. È il motivo per cui questo componente esiste: report e interventi ne
 * avevano due copie identiche carattere per carattere, e quella regola è comportamento,
 * non impaginazione — due copie di una regola sono due occasioni perché una cambi da sola.
 */
const DateRangeFilter = ({
    dateFrom,
    onDateFromChange,
    dateTo,
    onDateToChange,
    onClearDates,
    layout = "inline",
    stackedLabels = { from: "Da", to: "A" },
    fieldLabels = defaultFieldLabels,
}: DateRangeFilterProps) => {
    if (layout === "stacked") {
        return (
            <div className="flex flex-col gap-2">
                <div className="grid grid-cols-2 gap-3">
                    <label className="grid gap-1.5 text-sm font-medium">
                        {stackedLabels.from}
                        <DatePickerField
                            aria-label={fieldLabels.fromAriaLabel}
                            placeholder={fieldLabels.fromPlaceholder}
                            value={dateFrom ?? ""}
                            max={dateTo}
                            clearable
                            onValueChange={(value) => onDateFromChange(value || undefined)}
                            className="text-base md:text-sm"
                        />
                    </label>
                    <label className="grid gap-1.5 text-sm font-medium">
                        {stackedLabels.to}
                        <DatePickerField
                            aria-label={fieldLabels.toAriaLabel}
                            placeholder={fieldLabels.toPlaceholder}
                            value={dateTo ?? ""}
                            min={dateFrom}
                            clearable
                            onValueChange={(value) => onDateToChange(value || undefined)}
                            className="text-base md:text-sm"
                        />
                    </label>
                </div>
                {dateFrom || dateTo ? (
                    <Button
                        variant="ghost"
                        size="lg"
                        className="gap-2 self-start px-2"
                        onClick={onClearDates}
                        aria-label="Pulisci date"
                    >
                        <FilterX className="size-4" />
                        <span>Pulisci date</span>
                    </Button>
                ) : null}
            </div>
        );
    }

    return (
        <>
            <div className="flex items-center gap-1.5">
                <DatePickerField
                    aria-label={fieldLabels.fromAriaLabel}
                    placeholder={fieldLabels.fromPlaceholder}
                    value={dateFrom ?? ""}
                    max={dateTo}
                    clearable
                    onValueChange={(value) => onDateFromChange(value || undefined)}
                    fitContent
                    className="w-auto text-base md:text-sm"
                />
                <span className="text-sm text-muted-foreground">-</span>
                <DatePickerField
                    aria-label={fieldLabels.toAriaLabel}
                    placeholder={fieldLabels.toPlaceholder}
                    value={dateTo ?? ""}
                    min={dateFrom}
                    clearable
                    onValueChange={(value) => onDateToChange(value || undefined)}
                    fitContent
                    className="w-auto text-base md:text-sm"
                />
            </div>

            {dateFrom || dateTo ? (
                // Solo l'icona, con il nome nel tooltip: in Interventi i filtri devono stare in
                // una riga sola, e con la scritta "Pulisci date" (127px) non ci stavano. Subito
                // dopo le date, senza `ml-auto`: "Colonne" ha già il suo, e con due lo spazio
                // libero si divideva a metà e il pulsante finiva da solo in mezzo alla riga.
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button variant="ghost" size="icon-lg" onClick={onClearDates} aria-label="Pulisci date">
                            <FilterX className="size-5" />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>Pulisci date</TooltipContent>
                </Tooltip>
            ) : null}
        </>
    );
};

export default DateRangeFilter;
