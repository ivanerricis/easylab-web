import { useState, type ReactNode } from "react";
import { Download, Info } from "lucide-react";
import DateRangeFilter from "@/components/filters/date-range-filter";
import { SettingsCard, SettingsSection } from "@/components/settings/settingsUi";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
    getCustomersExportUrl,
    getInterventionsExportUrl,
    getReportsExportUrl,
    type InterventionExportParams,
    type ReportExportParams,
} from "@/lib/api";
import { reportStatusOptions } from "@/lib/reports";
import { interventionTypeOptions } from "@/lib/interventions";
import { allInterventionStates, interventionStateLabels, type InterventionState } from "@/lib/interventionStates";

/**
 * Esportazione CSV di clienti, report e interventi.
 *
 * I primi due pulsanti stavano nell'intestazione delle pagine Clienti e Report ed esportavano
 * "quello che c'è a schermo", cioè i filtri attivi in quel momento. Sono stati spostati qui
 * perché scaricare l'archivio è un'operazione sui dati, non una delle azioni quotidiane di
 * quelle pagine, che intanto si erano riempite di pulsanti. Il filtro non si è perso nel
 * trasloco: è diventato esplicito qui dentro, ed è ridotto a quello che serve a un'esportazione
 * (periodo, stato, tipo); la ricerca libera, che filtrava anche l'export, non ha senso in un
 * file da archiviare.
 */

/** Gli stessi valori accettati dalle rotte di export, non una copia scritta a mano. */
type ReportStatus = NonNullable<ReportExportParams["status"]>;
// Gli stessi stati del filtro dell'elenco interventi (0054): l'export li accetta uguali.
type InterventionStatusFilter = "all" | InterventionState;
type InterventionTypeFilter = NonNullable<InterventionExportParams["type"]>;

// Gli stessi stati del filtro dell'elenco report (0064): "Solo aperti" e "Solo chiusi" (qualunque
// chiusura) davanti a ogni singolo stato, con le etichette scritte una volta sola in `lib/reports.ts`.
const reportStatusFilterOptions: { value: ReportStatus; label: string }[] = [
    { value: "all", label: "Tutti" },
    ...reportStatusOptions.map((option) => ({
        value: option.value,
        label: option.value === "open" ? "Solo aperti" : option.value === "closed" ? "Solo chiusi" : option.label,
    })),
];

// "all" davanti alle opzioni già usate dall'elenco interventi: le etichette dei sei stati e dei
// tipi restano scritte una volta sola, in `lib/interventionStates.ts` e `lib/interventions.ts`.
const interventionStatusFilterOptions: { value: InterventionStatusFilter; label: string }[] = [
    { value: "all", label: "Tutti" },
    ...allInterventionStates.map((state) => ({ value: state, label: interventionStateLabels[state] })),
];

const interventionTypeFilterOptions: { value: InterventionTypeFilter; label: string }[] = [
    { value: "all", label: "Tutti" },
    ...interventionTypeOptions,
];

const ExportFilterSelect = <TValue extends string>({
    id,
    label,
    value,
    options,
    onValueChange,
}: {
    id: string;
    label: string;
    value: TValue;
    options: { value: TValue; label: string }[];
    onValueChange: (value: TValue) => void;
}) => (
    // Stesse misure delle etichette "Dal"/"Al" di `DateRangeFilter` accanto (riga da 20px, 6px
    // di stacco) e stessa altezza dei campi data (40px): prima le etichette erano a scalini e i
    // menu 4px più bassi delle date.
    <div className="grid gap-1.5">
        <Label htmlFor={id} className="leading-5">
            {label}
        </Label>
        <Select value={value} onValueChange={(next) => onValueChange(next as TValue)}>
            <SelectTrigger id={id} className="w-full data-[size=default]:h-10">
                <SelectValue />
            </SelectTrigger>
            <SelectContent>
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    </div>
);

const ExportDateRange = ({
    dateFrom,
    dateTo,
    onDateFromChange,
    onDateToChange,
    onClearDates,
}: {
    dateFrom: string | undefined;
    dateTo: string | undefined;
    onDateFromChange: (value: string | undefined) => void;
    onDateToChange: (value: string | undefined) => void;
    onClearDates: () => void;
}) => (
    // Il layout `stacked`, a due colonne: quello in riga, stretto in una cella da ~230px, metteva
    // le due date una sotto l'altra con il trattino rimasto appeso a destra della prima. Occupa
    // due colonne della griglia, così ogni data è larga quanto un menu.
    <div role="group" aria-label="Periodo" className="@md:col-span-2">
        <DateRangeFilter
            layout="stacked"
            stackedLabels={{ from: "Dal", to: "Al" }}
            dateFrom={dateFrom}
            onDateFromChange={onDateFromChange}
            dateTo={dateTo}
            onDateToChange={onDateToChange}
            onClearDates={onClearDates}
        />
    </div>
);

const ExportButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
    // `lg` (40px) come i menu e le date della stessa riga: con la misura di serie (36px) il
    // pulsante restava 4px più basso dei campi accanto.
    <Button type="button" variant="outline" size="lg" onClick={onClick}>
        <Download className="size-4" />
        {label}
    </Button>
);

// Colonne in base alla larghezza dei filtri, non dello schermo: le date hanno bisogno di ~160px
// ciascuna. Da 672px quattro colonne (stato, tipo, dal, al), da 448 due, sotto una. Etichette in
// alto (`items-start`): con `items-end` "Stato" e "Tipo" finivano più in basso di "Periodo".
const ExportFilters = ({ children }: { children: ReactNode }) => (
    <div className="@container min-w-0">
        <div className="grid items-start gap-3 @md:grid-cols-2 @2xl:grid-cols-4">{children}</div>
    </div>
);

/**
 * Una riga per tipo di file: nome, filtri, pulsante. Quali colonne ci sono sta nella (i), che si
 * apre anche con un tocco (un `title` sul telefono non si vede): prima era un paragrafo sotto ogni
 * card, e le tre card con il loro riquadro «Cosa esportare» erano una schermata e mezza.
 */
const ExportRow = ({
    anchorId,
    label,
    columns,
    filters,
    action,
}: {
    anchorId: string;
    label: string;
    columns: string;
    filters: ReactNode;
    action: ReactNode;
}) => (
    <div
        data-export-row={label}
        id={anchorId}
        className="grid scroll-mt-4 gap-3 border-t pt-4 first:border-t-0 first:pt-0 @3xl:grid-cols-[8rem_minmax(0,1fr)_auto] @3xl:items-end"
    >
        <div className="flex items-center gap-1 @3xl:self-center">
            <span className="font-semibold">{label}</span>
            <Popover>
                <PopoverTrigger asChild>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Cosa contiene il file ${label}`}>
                        <Info className="size-4 text-muted-foreground" />
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="max-w-xs text-sm">{columns}</PopoverContent>
            </Popover>
        </div>
        {filters}
        <div className="@3xl:self-end">{action}</div>
    </div>
);

const ExportSettingsSection = () => {
    const [reportStatus, setReportStatus] = useState<ReportStatus>("all");
    const [reportDateFrom, setReportDateFrom] = useState<string | undefined>(undefined);
    const [reportDateTo, setReportDateTo] = useState<string | undefined>(undefined);

    const [interventionStatus, setInterventionStatus] = useState<InterventionStatusFilter>("all");
    const [interventionType, setInterventionType] = useState<InterventionTypeFilter>("all");
    const [interventionDateFrom, setInterventionDateFrom] = useState<string | undefined>(undefined);
    const [interventionDateTo, setInterventionDateTo] = useState<string | undefined>(undefined);

    // Un download, non una chiamata XHR: il file lo serve il browser con il nome che arriva
    // dall'header `Content-Disposition`, e la sessione viaggia nel cookie come in ogni altra
    // richiesta. È lo stesso meccanismo delle stampe PDF.
    const download = (url: string) => {
        window.location.href = url;
    };

    return (
        <SettingsSection>
            <SettingsCard
                id="search-export"
                title="Esportazione"
                description="File CSV in UTF-8 con il segnabyte, così Excel apre gli accenti senza sbagliarli. Senza filtri esce l'archivio intero, in un file solo."
                contentClassName="@container gap-4"
            >
                <ExportRow
                    anchorId="search-export-customers"
                    label="Clienti"
                    columns="Una riga per cliente con id, nome, cognome, email, i due numeri di telefono, città e data di creazione."
                    filters={<p className="text-sm text-muted-foreground @3xl:self-center">Tutti i clienti.</p>}
                    action={<ExportButton label="Esporta clienti" onClick={() => download(getCustomersExportUrl())} />}
                />

                <ExportRow
                    anchorId="search-export-reports"
                    label="Report"
                    columns="Una riga per report con cliente e telefono, dispositivo, difetto, descrizione del problema e dell'intervento, prezzi, metodo di pagamento, stato e date."
                    filters={
                        <ExportFilters>
                            <ExportFilterSelect
                                id="export-reports-status"
                                label="Stato"
                                value={reportStatus}
                                options={reportStatusFilterOptions}
                                onValueChange={setReportStatus}
                            />
                            <ExportDateRange
                                dateFrom={reportDateFrom}
                                dateTo={reportDateTo}
                                onDateFromChange={setReportDateFrom}
                                onDateToChange={setReportDateTo}
                                onClearDates={() => {
                                    setReportDateFrom(undefined);
                                    setReportDateTo(undefined);
                                }}
                            />
                        </ExportFilters>
                    }
                    action={
                        <ExportButton
                            label="Esporta report"
                            onClick={() =>
                                download(
                                    getReportsExportUrl({
                                        status: reportStatus,
                                        dateFrom: reportDateFrom,
                                        dateTo: reportDateTo,
                                    })
                                )
                            }
                        />
                    }
                />

                <ExportRow
                    anchorId="search-export-interventions"
                    label="Interventi"
                    columns="Una riga per intervento con cliente e telefono, collaboratore, tipo, stato, data e orari, problema, descrizione e note, prezzo e data di creazione. Il periodo filtra la data di creazione, come nell'elenco interventi."
                    filters={
                        <ExportFilters>
                            <ExportFilterSelect
                                id="export-interventions-status"
                                label="Stato"
                                value={interventionStatus}
                                options={interventionStatusFilterOptions}
                                onValueChange={setInterventionStatus}
                            />
                            <ExportFilterSelect
                                id="export-interventions-type"
                                label="Tipo"
                                value={interventionType}
                                options={interventionTypeFilterOptions}
                                onValueChange={setInterventionType}
                            />
                            <ExportDateRange
                                dateFrom={interventionDateFrom}
                                dateTo={interventionDateTo}
                                onDateFromChange={setInterventionDateFrom}
                                onDateToChange={setInterventionDateTo}
                                onClearDates={() => {
                                    setInterventionDateFrom(undefined);
                                    setInterventionDateTo(undefined);
                                }}
                            />
                        </ExportFilters>
                    }
                    action={
                        <ExportButton
                            label="Esporta interventi"
                            onClick={() =>
                                download(
                                    getInterventionsExportUrl({
                                        status: interventionStatus,
                                        type: interventionType,
                                        dateFrom: interventionDateFrom,
                                        dateTo: interventionDateTo,
                                    })
                                )
                            }
                        />
                    }
                />
            </SettingsCard>
        </SettingsSection>
    );
};

export default ExportSettingsSection;
