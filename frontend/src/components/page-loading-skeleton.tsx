import { EntityCardListSkeleton } from "@/components/entity-card-list";
import DetailPageSkeleton, { detailSkeletonVariantForPath } from "@/components/detail-page-skeleton";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import DashboardSkeleton from "@/pages/dashboard/components/dashboard-skeleton";
import SettingsPageSkeleton from "@/pages/settings/settings-skeleton";

/**
 * `full`: due righe di filtri (cerca, selezioni, intervallo di date, colonne), come report e
 * interventi. `filtered`: una riga con ricerca e una selezione, come clienti, collaboratori e
 * tecnici. `simple`: solo aggiorna e ricerca, come dispositivi e difetti. `purchases` e `cash` hanno
 * righe tutte loro (l'aggiunta rapida; i riquadri del saldo e le frecce del mese): con lo scheletro
 * generico la pagina, arrivando, spostava tutto in basso.
 */
type ListSkeletonKind = "full" | "filtered" | "simple" | "purchases" | "cash";

const listSkeletonKindForPath = (pathname: string): ListSkeletonKind => {
    if (/^\/interventions$/.test(pathname)) {
        return "full";
    }

    if (pathname === "/purchases") {
        return "purchases";
    }

    if (pathname === "/cash") {
        return "cash";
    }

    if (/^\/(devices|issues)$/.test(pathname)) {
        return "simple";
    }

    return "filtered";
};

const ListPageSkeleton = ({ kind = "filtered" }: { kind?: ListSkeletonKind }) => (
    <div role="status" aria-busy="true" className="flex w-full flex-col gap-4 self-start">
        <span className="sr-only">Caricamento della pagina</span>
        <div aria-hidden="true" className="flex items-center justify-between gap-4 max-sm:hidden">
            <Skeleton className="h-8 w-40" />
            {kind === "cash" ? (
                // Stampa resoconto, Prelievo e Aggiunta: sul telefono tre icone quadrate.
                <div className="flex items-center gap-2">
                    <Skeleton className="h-10 w-40 max-md:w-10" />
                    <Skeleton className="h-10 w-28 max-md:w-10" />
                    <Skeleton className="h-10 w-28 max-md:w-10" />
                </div>
            ) : (
                <Skeleton className="h-9 w-40 max-sm:w-10" />
            )}
        </div>
        {kind === "purchases" ? (
            // L'aggiunta rapida: il campo e il pulsante «Aggiungi».
            <div aria-hidden="true" className="flex items-center gap-2">
                <Skeleton className="h-10 flex-1 sm:max-w-md" />
                <Skeleton className="h-10 w-28" />
            </div>
        ) : null}
        {kind === "cash" ? (
            <>
                {/* Sul telefono un riquadro solo (saldo e tre totali), più largo quattro riquadri. */}
                <Skeleton aria-hidden="true" className="h-[5.25rem] w-full rounded-lg md:hidden" />
                <div aria-hidden="true" className="@container max-md:hidden">
                    <div className="grid grid-cols-2 gap-3 @min-[56rem]:grid-cols-4">
                        {Array.from({ length: 4 }, (_, card) => (
                            <Skeleton key={card} className="h-[4.5rem] rounded-xl" />
                        ))}
                    </div>
                </div>
            </>
        ) : null}
        <div aria-hidden="true" className="flex flex-wrap gap-2">
            <Skeleton className="size-9" />
            <Skeleton className="h-9 w-60 max-sm:flex-1" />
            {kind === "full" ? (
                <>
                    <Skeleton className="h-9 w-56 max-sm:hidden" />
                    <Skeleton className="h-9 w-56 max-sm:hidden" />
                </>
            ) : null}
            {kind === "filtered" ? <Skeleton className="h-9 w-40 max-sm:hidden" /> : null}
            {kind === "purchases" ? <Skeleton className="h-9 w-36" /> : null}
            {kind === "cash" ? (
                <>
                    {/* Date, frecce del mese e tipo; sul telefono il pulsante «Filtri» e, sotto, le frecce. */}
                    <Skeleton className="h-9 w-64 max-md:hidden" />
                    <Skeleton className="h-9 w-44 max-md:hidden" />
                    <Skeleton className="h-9 w-40 max-md:hidden" />
                    <Skeleton className="h-10 w-24 md:hidden" />
                    <Skeleton className="h-10 w-full md:hidden" />
                </>
            ) : null}
            {/* Sul telefono gli interventi hanno il pulsante «Filtri» accanto alla ricerca. */}
            {kind === "full" ? <Skeleton className="h-9 w-20 sm:hidden" /> : null}
        </div>
        {kind === "full" ? (
            <div aria-hidden="true" className="flex justify-between gap-2 max-sm:hidden">
                <div className="flex items-center gap-2">
                    <Skeleton className="h-9 w-40" />
                    <Skeleton className="h-9 w-40" />
                </div>
                <Skeleton className="h-9 w-28" />
            </div>
        ) : null}
        {/* La tabella è quella vera (intestazione grigia, linee sottili) con le stesse celle-scheletro
            di `EntityTable` durante il primo caricamento: quando arriva il codice della pagina e
            mostra le proprie, a schermo non cambia niente. */}
        {/* Sotto 640 px gli elenchi sono schede (`EntityCardList`), e lo scheletro le imita: prima
            sul telefono compariva una tabella, che poi lasciava il posto alle schede. */}
        <EntityCardListSkeleton compact className="sm:hidden" />
        <div aria-hidden="true" className="max-sm:hidden">
            <Table containerClassName="h-auto overflow-hidden">
                <TableHeader>
                    <TableRow>
                        {Array.from({ length: 5 }, (_, cell) => (
                            <TableHead key={cell}>
                                <Skeleton className="h-4 w-16" />
                            </TableHead>
                        ))}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {Array.from({ length: 8 }, (_, row) => (
                        <TableRow key={row}>
                            {Array.from({ length: 5 }, (_, cell) => (
                                <TableCell key={cell}>
                                    <Skeleton className="h-4 w-full" />
                                </TableCell>
                            ))}
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </div>
    </div>
);

/**
 * Quello che la pagina mostra mentre ne arriva il codice (il `Suspense` di `MainLayout`): lo
 * scheletro della pagina che si sta aprendo, scelto dal percorso, con la stessa forma di quello
 * che la pagina mostrerà da sé mentre aspetta i dati. Prima era una rotellina sopra un velo, e
 * subito dopo la pagina mostrava i propri scheletri: due indicatori di fila per la stessa
 * attesa. Ora il secondo prende il posto del primo, e a schermo non cambia niente. Il fallback compare solo dopo un
 * attimo (`DelayedFallback` in `MainLayout`): se il codice arriva subito non si vede nessuno scheletro.
 */
const PageLoadingSkeleton = ({ pathname }: { pathname: string }) => {
    if (pathname === "/dashboard") {
        return <DashboardSkeleton />;
    }

    if (pathname === "/settings") {
        return <SettingsPageSkeleton />;
    }

    if (/^\/(interventions|clients|collaborators|technicians|contracts|providers)\/[^/]+/.test(pathname)) {
        return <DetailPageSkeleton variant={detailSkeletonVariantForPath(pathname)} label="Caricamento della pagina" />;
    }

    return <ListPageSkeleton kind={listSkeletonKindForPath(pathname)} />;
};

export default PageLoadingSkeleton;
