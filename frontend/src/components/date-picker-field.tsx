import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn, formatDate, formatDateISO } from "@/lib/utils";
import { CalendarDays } from "lucide-react";
import { useState } from "react";
import { it as italianLocale } from "react-day-picker/locale";

type Props = {
    id?: string;
    /** Segnala il campo come invalido: accende il bordo rosso del pulsante. */
    "aria-invalid"?: boolean;
    /** L'id del paragrafo d'errore, così lo screen reader lo legge insieme al campo. */
    "aria-describedby"?: string;
    /** Nome accessibile quando il campo non ha un'etichetta visibile (le date dei filtri). */
    "aria-label"?: string;
    value: string;
    onValueChange: (value: string) => void;
    placeholder?: string;
    className?: string;
    /**
     * Primo e ultimo giorno sceglibili (`AAAA-MM-GG`): gli altri restano grigi e non si cliccano.
     * È il vincolo "inizio ≤ fine" degli intervalli, che prima davano gli attributi `min`/`max`
     * del campo data nativo.
     */
    min?: string;
    max?: string;
    /**
     * Il campo può tornare vuoto: in fondo al calendario c'è «Cancella». Per le date facoltative
     * (filtri, intervallo di stampa); le date obbligatorie dei dialoghi restano sempre piene.
     */
    clearable?: boolean;
    /** Largo quanto il testo (data o segnaposto) invece che quanto il contenitore: le date dei filtri. */
    fitContent?: boolean;
};

const parseDateValue = (value: string) => {
    if (!value) {
        return undefined;
    }

    const [year, month, day] = value.split("-").map(Number);

    if (!year || !month || !day) {
        return undefined;
    }

    return new Date(year, month - 1, day);
};

const DatePickerField = ({
    id,
    "aria-invalid": ariaInvalid,
    "aria-describedby": ariaDescribedBy,
    value,
    onValueChange,
    "aria-label": ariaLabel,
    placeholder = "Seleziona data",
    className,
    min,
    max,
    clearable = false,
    fitContent = false,
}: Props) => {
    const [open, setOpen] = useState(false);
    const selectedDate = parseDateValue(value);
    const minDate = min ? parseDateValue(min) : undefined;
    const maxDate = max ? parseDateValue(max) : undefined;
    const label = selectedDate ? formatDate(selectedDate) : placeholder;
    // Anni del menu: 15 indietro e 5 avanti rispetto a oggi, allargati se la data già scelta
    // cade fuori (un intervento vecchio non deve perdere il suo anno nel menu).
    const currentYear = new Date().getFullYear();
    const firstYear = Math.min(currentYear - 15, selectedDate?.getFullYear() ?? currentYear);
    const lastYear = Math.max(currentYear + 5, selectedDate?.getFullYear() ?? currentYear);
    const today = formatDateISO(new Date());

    // Scelta (o tolta) la data il calendario si richiude da solo.
    const choose = (next: string) => {
        onValueChange(next);
        setOpen(false);
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>
                <Button
                    id={id}
                    aria-invalid={ariaInvalid}
                    aria-describedby={ariaDescribedBy}
                    aria-label={ariaLabel}
                    type="button"
                    variant="outline"
                    // Stesso corpo testo degli `Input`/`Textarea` dei dialoghi (vedi
                    // `CustomDialog`): qui va fissato nel componente perché non è un `Input` e
                    // quella regola non lo tocca. Nessun `!`: a differenza di `Input`, `Button`
                    // non ha un `md:text-sm` di base con cui competere. Alto 40px come gli altri campi
                    // dei dialoghi (vedi `CustomDialog`).
                    // `border-input`: il bordo dei campi, non quello (più chiaro) dei pulsanti
                    // outline; il fondo in scuro (`bg-input/30`) è già quello dei campi, che ora
                    // usano lo stesso. Senza data il testo è grigio come un segnaposto.
                    // Al passaggio del mouse resta bianco come gli altri campi: il fondo grigio dei
                    // pulsanti outline lo faceva sembrare un campo spento, accanto a uno spento davvero.
                    className={cn(
                        "h-10 w-full justify-start gap-2 border-input text-lg font-normal hover:bg-card dark:hover:bg-input/50",
                        !selectedDate && "text-muted-foreground",
                        className
                    )}
                >
                    <CalendarDays className="size-4" />
                    {fitContent ? (
                        // Largo quanto la più lunga fra la data e il segnaposto, scritte invisibili
                        // nella stessa cella: si adatta al testo di quella larghezza di schermo, senza
                        // tagli e senza cambiare misura quando si sceglie la data. Prima 124px fissi
                        // tagliavano "10/12/2…" fra 640 e 768px, dove il testo sale a 16px.
                        <span className="grid min-w-0">
                            <span className="col-start-1 row-start-1 truncate">{label}</span>
                            <span aria-hidden="true" className="invisible col-start-1 row-start-1 h-0">
                                00/00/0000
                            </span>
                            <span aria-hidden="true" className="invisible col-start-1 row-start-1 h-0">
                                {placeholder}
                            </span>
                        </span>
                    ) : (
                        <span className="truncate">{label}</span>
                    )}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-0">
                <Calendar
                    mode="single"
                    selected={selectedDate}
                    defaultMonth={selectedDate ?? maxDate ?? minDate}
                    disabled={[...(minDate ? [{ before: minDate }] : []), ...(maxDate ? [{ after: maxDate }] : [])]}
                    // In italiano e con la settimana che parte da lunedì, come il resto dell'app
                    // (il calendario degli interventi, le date scritte): prima il mese era "September",
                    // i giorni "Su Mo Tu…" con la domenica in testa, e i lettori di schermo leggevano
                    // "Go to the Next Month". Il locale di react-day-picker, non quello nudo di
                    // date-fns: aggiunge le etichette dei pulsanti e delle celle tradotte.
                    locale={italianLocale}
                    weekStartsOn={1}
                    // Sempre sei settimane: i mesi da cinque righe facevano cambiare l'altezza del
                    // calendario e il popover, vicino al bordo, saltava sopra e sotto il campo a
                    // ogni cambio di mese (card Trello #94).
                    fixedWeeks
                    // Mese e anno sono due menu a tendina: con le sole frecce, cambiare anno
                    // voleva dire dodici clic.
                    captionLayout="dropdown"
                    startMonth={new Date(firstYear, 0)}
                    endMonth={new Date(lastYear, 11)}
                    // Un clic sul giorno già scelto non toglie la data (`date` vuota): per
                    // svuotare il campo c'è «Cancella», come nel calendario del browser.
                    onSelect={(date) => {
                        if (date) {
                            choose(formatDateISO(date));
                        }
                    }}
                    className="rounded-t-md border-b-0"
                />
                {/* «Cancella» e «Oggi» in fondo, come nel calendario del browser che filtri e stampa
                    usavano prima. «Cancella» solo per le date facoltative; «Oggi» spento se oggi
                    cade fuori dai limiti. */}
                <div className="flex items-center justify-between gap-2 rounded-b-md border-t px-3 py-2">
                    {clearable ? (
                        <Button type="button" variant="ghost" size="sm" onClick={() => choose("")}>
                            Cancella
                        </Button>
                    ) : (
                        <span />
                    )}
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={(min !== undefined && today < min) || (max !== undefined && today > max)}
                        onClick={() => choose(today)}
                    >
                        Oggi
                    </Button>
                </div>
            </PopoverContent>
        </Popover>
    );
};

export default DatePickerField;
