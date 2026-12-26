import { interventionPhoneCard } from "@/lib/phoneCards";
import EntityTable, { type EntityColumn } from "@/components/entity-table";
import { interventionActionsColumn } from "@/hooks/useInterventionRowActions";
import FilterSelect from "@/components/filters/filter-select";
import TablePagination from "@/components/table-pagination";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { InterventionsLists } from "@/hooks/useInterventionsOf";
import { interventionLegend } from "@/lib/statusLegends";
import { getInterventionRowColor } from "@/lib/interventions";
import { allInterventionStates, interventionStateLabels } from "@/lib/interventionStates";
import type { InterventionDto } from "@/types/dtos";
import { FileSignature, Folder, HardHat, ListFilter, MonitorSmartphone, type LucideIcon } from "lucide-react";
import type { RowAction } from "@/components/row-actions";
import { useMemo, type ReactNode } from "react";

export type InterventionsTab = "interventions" | "contracts" | "devices" | "files";

type InterventionsTabsProps = {
    activeTab: InterventionsTab;
    onTabChange: (tab: InterventionsTab) => void;
    lists: InterventionsLists;
    interventionColumns: EntityColumn<InterventionDto>[];
    /** Le stesse chiavi dell'hook: `customer-interventions`, `collaborator-interventions`. */
    tableKeyPrefix: "customer" | "collaborator";
    /** "cliente", "collaboratore": per le etichette e i messaggi di lista vuota. */
    ownerNoun: string;
    onOpenIntervention: (id: number) => void;
    /**
     * I pulsanti di riga degli interventi (`useInterventionRowActions`). Con questa la tabella
     * ha in più la colonna delle azioni; senza, come nella scheda del collaboratore, no.
     */
    getInterventionActions?: (intervention: InterventionDto) => RowAction[];
    /**
     * La seconda tab, solo nella scheda del cliente: il filtro (sulla riga delle tab, come quello degli
     * interventi) e il contenuto. Senza, la tab è una sola, come nella scheda del collaboratore.
     */
    contractsTab?: { filter: ReactNode; content: ReactNode };
    /** La terza tab, solo nella scheda del cliente: i suoi dispositivi, senza filtro. */
    devicesTab?: { filter?: ReactNode; content: ReactNode };
    /** La quarta tab, solo nella scheda del cliente: i suoi file e cartelle, senza filtro. */
    filesTab?: { content: ReactNode };
    /**
     * Quanti elementi ha ogni tab, scritti accanto all'etichetta. Una chiave assente o `undefined`
     * (lista non ancora caricata, o filtrata: il totale non sarebbe quello vero) non mostra niente.
     * Senza questa prop le tab restano com'erano (scheda del collaboratore).
     */
    counts?: Partial<Record<InterventionsTab, number | undefined>>;
};

/** Il numero accanto all'etichetta, in un badge col colore del testo: grigio attenuato era illeggibile sulla tab attiva (blu). */
const TabCount = ({ value }: { value: number | undefined }) =>
    value == null ? null : (
        // Niente `ml-*`: la tab ha già il suo `gap-1.5`, e i due spazi sommati costavano 24px
        // alla riga del telefono.
        <span className="rounded-full bg-current/15 px-1 py-px text-xs font-medium tabular-nums sm:px-1.5">
            <span className="sr-only">:</span>
            {` ${value}`}
        </span>
    );

/**
 * L'etichetta di una tab. Con più tab, sul telefono restano l'icona (la stessa del menu laterale)
 * e il numero: con i nomi interi e numeri a tre cifre la riga chiedeva ~400px su 351 e «File»
 * usciva dallo schermo. Il nome resta per i lettori di schermo e nel `title` della tab. Così ci
 * stanno numeri fino a 5 cifre a 375px e fino a 4 a 320px (misurato).
 */
const TabLabel = ({ icon: Icon, label, compact }: { icon: LucideIcon; label: string; compact: boolean }) =>
    compact ? (
        <>
            <Icon aria-hidden="true" className="size-4 shrink-0 sm:hidden" />
            <span className="max-sm:sr-only">{label}</span>
        </>
    ) : (
        label
    );

/** Lo stesso filtro "Stato" dell'elenco interventi (0054), nelle schede di cliente e collaboratore. */
const interventionStateOptions = allInterventionStates.map((state) => ({
    value: state,
    label: interventionStateLabels[state],
}));

/**
 * Le tab delle schede di cliente e collaboratore (più contratti e dispositivi, solo per il cliente), con il filtro sulla stessa riga e la tabella
 * con la sua impaginazione sotto. Erano circa 120 righe identiche nelle due pagine. Gli interventi in
 * laboratorio (i vecchi report) stanno fra gli interventi, con il tipo nella colonna.
 */
const InterventionsTabs = ({
    activeTab,
    onTabChange,
    lists,
    interventionColumns,
    tableKeyPrefix,
    ownerNoun,
    onOpenIntervention,
    getInterventionActions,
    contractsTab,
    devicesTab,
    filesTab,
    counts,
}: InterventionsTabsProps) => {
    const { interventions } = lists;
    // Una tab sola (scheda del collaboratore) ci sta sempre: il nome resta scritto.
    const compact = contractsTab != null || devicesTab != null || filesTab != null;
    // Memorizzate: un array nuovo a ogni render farebbe ridisegnare tutte le righe (`memo`).
    const hasInterventionActions = getInterventionActions != null;
    const interventionTableColumns = useMemo(
        () => (hasInterventionActions ? [...interventionColumns, interventionActionsColumn] : interventionColumns),
        [interventionColumns, hasInterventionActions]
    );

    return (
        <Tabs
            value={activeTab}
            onValueChange={(value) => onTabChange(value as InterventionsTab)}
            className="min-h-0 flex-1"
        >
            {/* Tab e filtro sulla stessa riga, anche su mobile: su due righe il filtro sembrava un
                controllo a sé, staccato dalla lista che filtra, e toglieva una riga alla tabella.
                Il filtro è uno solo e mostra le voci del tab aperto. `flex-wrap`: sul telefono, con i
                numeri accanto alle tab, il filtro non ci stava più e veniva schiacciato a 20px; ora
                va a capo sotto le tab, allineato a destra. */}
            <div className="flex flex-wrap items-center justify-between gap-2">
                {/* Sul telefono colonne larghe quanto il loro contenuto e non tutte uguali, con icona e
                    numero al posto del nome (vedi `TabLabel`). Se ancora non bastasse, la riga scorre
                    invece di schiacciarsi. */}
                <TabsList
                    className={
                        compact
                            ? // A tutta riga, colonne uguali: con le icone ci stanno, e si toccano meglio.
                              "max-sm:w-full max-sm:auto-cols-fr max-sm:overflow-x-auto"
                            : "max-sm:max-w-full max-sm:auto-cols-auto max-sm:overflow-x-auto"
                    }
                >
                    <TabsTrigger
                        value="interventions"
                        className="px-1 sm:px-3"
                        title={compact ? "Interventi" : undefined}
                    >
                        <TabLabel icon={HardHat} label="Interventi" compact={compact} />
                        <TabCount value={counts?.interventions} />
                    </TabsTrigger>
                    {contractsTab ? (
                        <TabsTrigger value="contracts" className="px-1 sm:px-3" title="Contratti">
                            <TabLabel icon={FileSignature} label="Contratti" compact={compact} />
                            <TabCount value={counts?.contracts} />
                        </TabsTrigger>
                    ) : null}
                    {devicesTab ? (
                        <TabsTrigger value="devices" className="px-1 sm:px-3" title="Dispositivi">
                            <TabLabel icon={MonitorSmartphone} label="Dispositivi" compact={compact} />
                            <TabCount value={counts?.devices} />
                        </TabsTrigger>
                    ) : null}
                    {filesTab ? (
                        <TabsTrigger value="files" className="px-1 sm:px-3" title="File">
                            <TabLabel icon={Folder} label="File" compact={compact} />
                            <TabCount value={counts?.files} />
                        </TabsTrigger>
                    ) : null}
                </TabsList>
                <div className="ml-auto">
                    {activeTab === "files" ? null : activeTab === "devices" ? (
                        (devicesTab?.filter ?? null)
                    ) : activeTab === "contracts" && contractsTab ? (
                        contractsTab.filter
                    ) : (
                        <FilterSelect
                            variant="inline"
                            value={interventions.filter}
                            onValueChange={interventions.setFilter}
                            options={interventionStateOptions}
                            allOption={{ value: "all", label: "Tutti gli interventi" }}
                            label="Filtra gli interventi per stato"
                            icon={ListFilter}
                        />
                    )}
                </div>
            </div>

            <TabsContent value="interventions" aria-label={`Interventi del ${ownerNoun}`} className="min-h-0 flex-1">
                <div className="scroll-hint-y min-h-0 flex-1 phone-flow overflow-auto">
                    <EntityTable
                        tableKey={`${tableKeyPrefix}-interventions`}
                        columns={interventionTableColumns}
                        rows={interventions.rows}
                        getRowActions={getInterventionActions}
                        getRowKey={(row) => row.id}
                        emptyMessage={`Nessun intervento associato a questo ${ownerNoun}.`}
                        getRowStatusColor={(row) => getInterventionRowColor(row)}
                        onRowOpen={(row) => onOpenIntervention(row.id)}
                        isInitialLoading={interventions.isInitialLoading}
                        isRefetching={interventions.isRefetching}
                        loadError={interventions.error}
                        onRetry={() => void interventions.reload()}
                        skeletonRowCount={interventions.pageSize}
                        phoneCard={interventionPhoneCard}
                    />
                </div>

                <TablePagination
                    currentPage={interventions.page}
                    totalPages={interventions.totalPages}
                    totalItems={interventions.totalItems}
                    pageSize={interventions.pageSize}
                    onPageChange={interventions.setPage}
                    onPageSizeChange={interventions.setPageSize}
                    loadMore={interventions.loadMore}
                    legend={interventionLegend}
                />
            </TabsContent>

            {contractsTab ? (
                <TabsContent value="contracts" aria-label={`Contratti del ${ownerNoun}`} className="min-h-0 flex-1">
                    {contractsTab.content}
                </TabsContent>
            ) : null}

            {devicesTab ? (
                <TabsContent value="devices" aria-label={`Dispositivi del ${ownerNoun}`} className="min-h-0 flex-1">
                    {devicesTab.content}
                </TabsContent>
            ) : null}

            {filesTab ? (
                <TabsContent value="files" aria-label={`File del ${ownerNoun}`} className="min-h-0 flex-1">
                    {filesTab.content}
                </TabsContent>
            ) : null}
        </Tabs>
    );
};

export default InterventionsTabs;
