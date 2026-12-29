import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { Fragment, memo, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Phone, RefreshCw } from "lucide-react";
import PhoneActionsSheet from "@/components/phone/phone-actions-sheet";
import PhoneListCard, { PhoneListCardSkeleton } from "@/components/phone/phone-list-card";
import type { RowAction } from "@/components/row-actions";
import StatusBadge from "@/components/status-badge";
import SwipeableCard, { type SwipeActions } from "@/components/phone/swipeable-card";
import type { PhoneCard } from "@/lib/phoneCards";
import { formatPhoneHref } from "@/lib/phoneLink";
import { useResolveStatusColor } from "@/components/status-colors-context";
import { emptyValuePlaceholder } from "@/components/table-cells";
import DetailItem, { DetailGrid } from "@/components/detail-item";
import { isStatusColor, statusStyles, type StatusColor } from "@/lib/statusColors";

/**
 * Dove va una colonna nella scheda su mobile. Lo dice la colonna stessa, accanto alla sua
 * definizione, invece di una proprietà per ogni tabella: prima il titolo arrivava come
 * `titleColumnKey` e andava fatto passare per `EntityTable`, `EntityCrudTable` e ogni pagina,
 * col risultato che le quattro anagrafiche non ce l'avevano affatto.
 *
 * - `title`: il titolo della scheda. Più colonne `title` si leggono una di seguito all'altra
 *   (nome e cognome).
 * - `badge`: lo stato, in un badge in alto a destra colorato come la riga della tabella.
 * - `wide`: un valore che tende a essere lungo (difetto, email): va sotto la sua etichetta,
 *   allineato a sinistra, invece di andare a capo tre volte stretto a destra dell'etichetta.
 *
 * Le colonne senza posto sono i dettagli, una riga ciascuna: etichetta a sinistra, valore a
 * destra, linea sottile fra le righe. È lo schema delle schede di dettaglio (`DetailGrid
 * layout="rows"`), usato qui tale e quale: la lista e la scheda che si apre toccandone una voce
 * si leggono allo stesso modo.
 */
export type EntityCardSlot = "title" | "badge" | "wide";

export type EntityCardColumn<T> = {
    key: string;
    header: string;
    render: (row: T) => ReactNode;
    cardSlot?: EntityCardSlot;
    /**
     * Un dettaglio secondario, che nella scheda si vede solo aprendola. La scheda di un report
     * aveva otto righe e superava l'altezza di un telefono: in una lista si cerca il cliente, il
     * dispositivo e il difetto, il resto serve solo a volte. Il comando per aprirla c'è solo se
     * la lista ha almeno una colonna così.
     */
    cardCollapsed?: boolean;
    /**
     * Toglie la riga da una singola scheda quando per quella voce non dice niente: l'errore di un
     * log riuscito, per esempio. Deciso scheda per scheda e non per la lista intera: con un solo
     * errore in pagina, prima tutte le schede riuscite mostravano "Errore" con il valore vuoto.
     */
    cardHiddenWhen?: (row: T) => boolean;
    /**
     * Il valore nella scheda, quando deve essere diverso da quello in tabella: il telefono
     * diventa un link da toccare per chiamare, lo stato dell'intervento dice cosa significa il
     * colore («Da incassare», «Da fatturare»…). Senza, la scheda usa `render`.
     */
    cardRender?: (row: T) => ReactNode;
    /**
     * Il colore della pillola per la colonna `badge`, quando non viene dallo stato della riga (es. il
     * tipo di movimento in Cassa). Così la colonna dà un testo semplice e la pillola resta una sola:
     * prima la Cassa disegnava la sua dentro quella grigia della scheda.
     */
    cardBadgeColor?: (row: T) => StatusColor;
};

/** Il valore di una colonna nella scheda: vedi `cardRender`. */
const renderCardValue = <T,>(column: EntityCardColumn<T>, row: T) => (column.cardRender ?? column.render)(row);

/**
 * «Creato il» serve di rado su un telefono: in tutte le liste va fra gli «Altri dettagli», senza
 * doverlo segnare colonna per colonna. Stessa idea della chiave `id` qui sotto.
 */
const isCollapsedInCard = <T,>(column: EntityCardColumn<T>) =>
    column.cardCollapsed === true || column.key === "createdAt";

/**
 * La colonna dell'ID non è un dettaglio come gli altri: è un riferimento ("il report 3174"),
 * quindi va sopra il titolo come `#3174` invece di occupare una riga intera. Tutte le liste
 * dell'app ce l'hanno con questa chiave, come "actions" per i pulsanti in `EntityTable`.
 */
const idColumnKey = "id";

/**
 * Le azioni dello swipe, per direzione del dito: la `key` di un'azione di riga, oppure `call` per chiamare il
 * numero della scheda. Una riga che non ha quell'azione (una voce già tolta, un cliente senza telefono)
 * da quella parte non si trascina.
 */
export type PhoneSwipe = { left?: string; right?: string };

type EntityCardListProps<T> = {
    className?: string;
    columns: EntityCardColumn<T>[];
    rows: T[];
    getRowKey: (row: T) => React.Key;
    /** Significato o colore di stato della scheda ("intervention.unpaid", "red"), come `getRowStatusColor`. */
    getStatusColor?: (row: T) => string | undefined;
    renderActions?: (row: T) => ReactNode;
    /**
     * Con questa la scheda è quella corta (`PhoneListCard`): tre righe di testo invece dell'elenco dei
     * dettagli, e le azioni (`getRowActions`) dietro i tre puntini.
     */
    phoneCard?: (row: T) => PhoneCard;
    /** Solo con `phoneCard`: l'intestazione sotto cui sta la riga (il giorno). Le righe arrivano già in ordine. */
    getGroupLabel?: (row: T) => string;
    getRowActions?: (row: T) => RowAction[];
    /** Solo con `phoneCard`: le azioni che partono trascinando la scheda di lato. */
    phoneSwipe?: PhoneSwipe;
    /** Apre la scheda della riga con un tap sulla card (su mobile non c'è il doppio click). */
    onRowOpen?: (row: T) => void;
    /**
     * Selezione multipla (la stessa di `EntityTable`): con `selectedKeys` e `onToggleSelected` ogni
     * scheda ha la sua casella nell'intestazione, sopra al pulsante che apre la scheda.
     */
    selectedKeys?: ReadonlySet<React.Key>;
    onToggleSelected?: (rowKey: React.Key) => void;
    getSelectionLabel?: (row: T) => string;
    emptyMessage: string;
    /**
     * Il messaggio dell'ultimo caricamento fallito (`error` di `usePaginatedRows`): senza righe,
     * va al posto di `emptyMessage`, con "Riprova" se c'è `onRetry`. Vedi `LoadErrorState`.
     */
    loadError?: string | null;
    onRetry?: () => void;
    /** Primo caricamento: schede-scheletro invece di un vuoto che poi salta. */
    isInitialLoading?: boolean;
    skeletonCardCount?: number;
    /**
     * Da quale larghezza le schede lasciano il posto alla tabella. Di serie `sm:hidden`, come
     * `EntityTable`; i Log di Impostazioni lo spostano su una container query perché la loro
     * tabella non ci sta in una sezione stretta. È una prop a sé e non un `className`: per
     * mostrare le schede oltre `sm` da fuori servirebbe un `sm:flex`, che romperebbe lo stato
     * vuoto (un blocco centrato, non un flex).
     */
    hiddenFromClassName?: string;
};

const cardClassName = "relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs";

type EntityCardProps<T> = {
    row: T;
    rowKey: React.Key;
    idColumn?: EntityCardColumn<T>;
    titleColumns: EntityCardColumn<T>[];
    badgeColumn?: EntityCardColumn<T>;
    detailColumns: EntityCardColumn<T>[];
    showIdAboveTitle: boolean;
    statusColor?: string;
    renderActions?: (row: T) => ReactNode;
    onRowOpen?: (row: T) => void;
    /** `undefined` = lista senza selezione. Entra nel confronto del `memo`: cambia la casella. */
    isSelected?: boolean;
    onToggleSelected?: (rowKey: React.Key) => void;
    selectionLabel?: string;
};

/**
 * Confronta solo le prop che contano per decidere se ridisegnare la scheda: stessa lista di
 * `areRowPropsEqual` in `entity-table.tsx`, per la stessa ragione — `renderActions` resta fuori
 * apposta perché arriva quasi sempre come closure inline diversa a ogni render del chiamante,
 * anche quando la riga non c'entra.
 *
 * Non generica (T fisso a `unknown`): è la forma che `memo` si aspetta per il suo secondo
 * argomento, e il confronto qui dentro è comunque per campo, non serve conoscere T per davvero.
 */
const areCardPropsEqual = (prev: EntityCardProps<unknown>, next: EntityCardProps<unknown>) =>
    prev.row === next.row &&
    prev.rowKey === next.rowKey &&
    prev.idColumn === next.idColumn &&
    prev.titleColumns === next.titleColumns &&
    prev.badgeColumn === next.badgeColumn &&
    prev.detailColumns === next.detailColumns &&
    prev.showIdAboveTitle === next.showIdAboveTitle &&
    prev.statusColor === next.statusColor &&
    prev.isSelected === next.isSelected;

/**
 * Una scheda, isolata in un componente a parte e avvolta in `memo`: stessa ragione di
 * `EntityTableRow` in `entity-table.tsx`, di cui questa è la forma su mobile della stessa riga.
 * Le colonne derivate (`titleColumns`, `detailColumns`, ...) arrivano già calcolate e
 * memoizzate dal chiamante: senza, un nuovo array a ogni render di `EntityCardList` avrebbe
 * invalidato da solo il confronto qui sopra per ogni scheda.
 */
const EntityCardImpl = <T,>({
    row,
    idColumn,
    titleColumns,
    badgeColumn,
    detailColumns,
    showIdAboveTitle,
    statusColor,
    renderActions,
    onRowOpen,
    rowKey,
    isSelected,
    onToggleSelected,
    selectionLabel,
}: EntityCardProps<T>) => {
    const status = isStatusColor(statusColor) ? statusStyles[statusColor] : null;
    // Ricalcolate solo quando `row` cambia, come `actionsNode` in `EntityTableRowImpl`: vedi il
    // commento lì per il perché non è un ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const actionsNode = useMemo(() => renderActions?.(row), [row]);
    const [isExpanded, setIsExpanded] = useState(false);
    const detailsId = useId();
    const titleId = useId();
    const hiddenCount = detailColumns.filter(isCollapsedInCard).length;
    const visibleDetailColumns = (
        isExpanded ? detailColumns : detailColumns.filter((column) => !isCollapsedInCard(column))
    ).filter((column) => !column.cardHiddenWhen?.(row));

    const renderTitle = () => {
        const parts = titleColumns
            .map((column) => ({ key: column.key, value: renderCardValue(column, row) }))
            .filter(({ value }) => value != null && value !== "" && value !== emptyValuePlaceholder);

        if (parts.length > 0) {
            return parts.map(({ key, value }, index) => (
                <span key={key}>
                    {index > 0 ? " " : null}
                    {value}
                </span>
            ));
        }

        // Senza una colonna titolo la scheda si chiama col suo ID, che allora non si ripete sopra.
        return idColumn ? `#${String(idColumn.render(row))}` : null;
    };

    return (
        <article className={cn(cardClassName, onRowOpen && "cursor-pointer active:bg-muted/40")}>
            {status ? (
                <span aria-hidden="true" className={cn("absolute inset-y-0 left-0 w-1.5", status.stripe)} />
            ) : null}

            <div className="flex items-start justify-between gap-3 px-4 pt-3.5">
                <div className="flex min-w-0 items-start gap-3">
                    {isSelected !== undefined ? (
                        // `relative z-10`: il pulsante steso su tutta la scheda non deve coprirla.
                        <Checkbox
                            checked={isSelected}
                            onCheckedChange={() => onToggleSelected?.(rowKey)}
                            aria-label={selectionLabel ?? "Seleziona riga"}
                            className="relative z-10 mt-1"
                        />
                    ) : null}
                    <div className="flex min-w-0 flex-col items-start">
                        {/* Il numero sopra il nome, in una pillola nel colore del testo: piccolo e
                        grigio sotto il nome si perdeva, ed è ciò che si cerca per primo quando
                        il cliente al telefono dice "il report 3174". */}
                        {showIdAboveTitle ? (
                            <p className="mb-1 rounded-md bg-muted px-1.5 py-0.5 text-sm font-semibold text-foreground tabular-nums">
                                #{idColumn?.render(row)}
                            </p>
                        ) : null}
                        {/* `h2` e non `h3`: nelle liste il titolo sopra è l'`h1` della pagina, e un
                        salto di livello fa credere a chi naviga per titoli che manchi un pezzo. */}
                        {/* Con `onRowOpen` la scheda si apre da un vero pulsante, steso su tutta la
                        scheda (la scheda è `relative`): l'`onClick` sull'`article` non si
                        raggiungeva da tastiera né con i comandi a scansione, e un tap qualunque
                        sulla scheda continua ad aprirla. Il pulsante è un fratello del titolo e
                        prende il nome da lui (`aria-labelledby`), invece di contenerlo: prima il
                        titolo stava dentro il pulsante, e un titolo con qualcosa di cliccabile (il
                        nome del cliente come link, il tipo di intervento con il dettaglio a
                        comparsa) diventava un link o un pulsante dentro un pulsante, HTML non
                        valido che React segnalava. Gli elementi interattivi della scheda (link e
                        pulsanti del titolo, azioni, "Altri dettagli", link nei dettagli) stanno
                        sopra con `relative z-10`, così il pulsante steso non li copre. Il focus è
                        disegnato con l'offset negativo: la scheda ha `overflow-hidden` e un
                        contorno esterno verrebbe tagliato. */}
                        <h2
                            id={titleId}
                            className="text-base leading-snug font-semibold [overflow-wrap:anywhere] [&_a]:relative [&_a]:z-10 [&_button]:relative [&_button]:z-10"
                        >
                            {renderTitle()}
                        </h2>
                        {onRowOpen ? (
                            <button
                                type="button"
                                aria-labelledby={titleId}
                                onClick={() => onRowOpen(row)}
                                className="absolute inset-0 cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring)"
                            />
                        ) : null}
                    </div>
                </div>
                {badgeColumn ? (
                    <StatusBadge
                        color={
                            badgeColumn.cardBadgeColor?.(row) ?? (isStatusColor(statusColor) ? statusColor : undefined)
                        }
                    >
                        <span className="sr-only">{badgeColumn.header}: </span>
                        {renderCardValue(badgeColumn, row)}
                    </StatusBadge>
                ) : null}
            </div>

            {visibleDetailColumns.length > 0 ? (
                // Prima i dettagli erano su due colonne, etichetta sopra e valore sotto (CHANGELOG
                // 2026-09-10): le righe etichetta/valore di allora mandavano a capo i valori lunghi
                // allineati a destra. Qui quel problema lo risolve `wide` → `longText`, che mette il
                // valore sotto l'etichetta, come fanno problema e note nella scheda report.
                <div
                    id={detailsId}
                    className={cn("px-4 pt-2 [&_a]:relative [&_a]:z-10", hiddenCount > 0 ? "pb-1" : "pb-2.5")}
                >
                    {/* Righe più basse che nelle schede di dettaglio (`py-1.5` invece di `py-2.5`): in
                    una lista si scorrono tante schede, e così ne stanno almeno due per schermata. */}
                    <DetailGrid layout="rows" className="-my-1.5 [&>div]:py-1.5">
                        {visibleDetailColumns.map((column) => (
                            <DetailItem
                                key={column.key}
                                label={column.header}
                                value={renderCardValue(column, row)}
                                longText={column.cardSlot === "wide"}
                            />
                        ))}
                    </DetailGrid>
                </div>
            ) : (
                <div className="pb-3.5" />
            )}

            {hiddenCount > 0 ? (
                // Stessa freccia della card dei dati nella scheda cliente, ma con il testo: in
                // una lista di schede una freccia sola in fondo non si capisce a cosa si riferisca.
                // Le righe nascoste non sono nel DOM, non solo nascoste col CSS: le schede ci
                // sono solo su telefono, e lì da chiuse non devono esserci per nessuno.
                <button
                    type="button"
                    aria-expanded={isExpanded}
                    aria-controls={detailsId}
                    onClick={() => setIsExpanded((expanded) => !expanded)}
                    className={cn(
                        "relative z-10 flex w-full items-center justify-center gap-1.5 px-4 pb-2.5 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:text-foreground focus-visible:underline",
                        "min-h-10 pointer-coarse:min-h-11"
                    )}
                >
                    {isExpanded ? "Meno dettagli" : `Altri dettagli (${hiddenCount})`}
                    <ChevronDown className={cn("size-4 transition-transform", isExpanded && "rotate-180")} />
                </button>
            ) : null}

            {renderActions ? (
                // I pulsanti si dividono la larghezza della scheda: su un telefono sono l'unico
                // modo di agire sulla riga, e un bersaglio largo quanto un pollice sbaglia meno
                // di un'icona da 40px allineata a destra. `empty:hidden` per le righe bloccate
                // (la voce fissa dei difetti), che non hanno pulsanti: senza, restava una fascia
                // grigia vuota in fondo.
                // La striscia di stato copre i primi 6px a sinistra: senza compensarli lo spazio
                // visibile a sinistra dei pulsanti era la metà di quello a destra (`pl-4.5` =
                // 12px di padding + 6px di striscia).
                <div
                    className={cn(
                        "relative z-10 flex items-center gap-2 border-t bg-muted/40 px-3 py-2.5 *:h-11 *:w-auto *:min-w-0 *:flex-1 empty:hidden",
                        status && "pl-4.5"
                    )}
                >
                    {actionsNode}
                </div>
            ) : null}
        </article>
    );
};

// `memo` da solo non capisce i generici: il cast riporta il tipo che ha `EntityCardImpl`.
const EntityCard = memo(EntityCardImpl, areCardPropsEqual) as typeof EntityCardImpl;

type CompactCardProps<T> = {
    row: T;
    phoneCard: (row: T) => PhoneCard;
    badgeColumn?: EntityCardColumn<T>;
    statusColor?: string;
    isGrouped: boolean;
    onRowOpen?: (row: T) => void;
    onOpenMenu?: (row: T) => void;
    getSwipeActions?: (row: T) => SwipeActions;
    rowKey: React.Key;
    isSelected?: boolean;
    onToggleSelected?: (rowKey: React.Key) => void;
    selectionLabel?: string;
};

/** `onRowOpen` fuori dal confronto, come sopra: è una funzione nuova a ogni render del chiamante. */
const areCompactCardPropsEqual = (prev: CompactCardProps<unknown>, next: CompactCardProps<unknown>) =>
    prev.row === next.row &&
    prev.phoneCard === next.phoneCard &&
    prev.badgeColumn === next.badgeColumn &&
    prev.statusColor === next.statusColor &&
    prev.isGrouped === next.isGrouped &&
    prev.isSelected === next.isSelected &&
    // Le azioni di una riga possono comparire dopo (in Cassa dipendono dalla larghezza).
    prev.onOpenMenu === next.onOpenMenu &&
    prev.getSwipeActions === next.getSwipeActions;

const CompactCardImpl = <T,>({
    row,
    phoneCard,
    badgeColumn,
    statusColor,
    isGrouped,
    onRowOpen,
    onOpenMenu,
    getSwipeActions,
    rowKey,
    isSelected,
    onToggleSelected,
    selectionLabel,
}: CompactCardProps<T>) => {
    const card = (
        <PhoneListCard
            card={phoneCard(row)}
            badge={badgeColumn ? renderCardValue(badgeColumn, row) : undefined}
            badgeLabel={badgeColumn?.header}
            badgeColor={badgeColumn?.cardBadgeColor?.(row)}
            statusColor={isStatusColor(statusColor) ? statusColor : undefined}
            heading={isGrouped ? "h3" : "h2"}
            onOpen={onRowOpen ? () => onRowOpen(row) : undefined}
            onOpenMenu={onOpenMenu ? () => onOpenMenu(row) : undefined}
            isSelected={isSelected}
            onToggleSelected={() => onToggleSelected?.(rowKey)}
            selectionLabel={selectionLabel}
        />
    );

    return getSwipeActions ? <SwipeableCard getActions={() => getSwipeActions(row)}>{card}</SwipeableCard> : card;
};

const CompactCard = memo(CompactCardImpl, areCompactCardPropsEqual) as typeof CompactCardImpl;

/**
 * "Impossibile caricare …" con il pulsante "Riprova", al posto del messaggio di lista vuota.
 *
 * Prima una lista che non si era potuta leggere (rete assente, server fermo) e una lista
 * davvero vuota erano la stessa cosa a schermo: sparito il toast, restava "Nessun report
 * disponibile.", che è un'affermazione falsa, e per riprovare bisognava ricaricare l'intera
 * applicazione. Condiviso fra la tabella (`EntityTable`) e le schede, che lo mostrano uguale.
 */
export const LoadErrorState = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
    <div className="flex flex-col items-center gap-3 text-center">
        <p className="font-medium text-foreground">{message}.</p>
        {onRetry ? (
            <Button type="button" variant="outline" onClick={onRetry}>
                <RefreshCw />
                Riprova
            </Button>
        ) : null}
    </div>
);

/**
 * Le schede-scheletro del primo caricamento. Esportate perché le usa anche lo scheletro della
 * pagina (`PageLoadingSkeleton`) sul telefono: così, quando arriva il codice della pagina e mostra
 * le sue, a schermo non cambia niente, come per la tabella su desktop.
 */
export const EntityCardListSkeleton = ({
    count = 3,
    className,
    compact = false,
}: {
    count?: number;
    className?: string;
    /** Le schede corte (`phoneCard`): basse, quindi ne servono di più per riempire lo schermo. */
    compact?: boolean;
}) =>
    compact ? (
        <div className={cn("flex flex-col gap-2.5", className)} aria-busy="true">
            {Array.from({ length: count + 3 }, (_, index) => (
                <PhoneListCardSkeleton key={`skeleton-${index}`} />
            ))}
        </div>
    ) : (
        <div className={cn("flex flex-col gap-3", className)} aria-busy="true">
            {Array.from({ length: count }, (_, index) => (
                <div key={`skeleton-${index}`} className={cn(cardClassName, "p-4")}>
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex flex-1 flex-col gap-1.5">
                            <Skeleton className="h-6 w-14" />
                            <Skeleton className="h-5 w-2/3" />
                        </div>
                        <Skeleton className="h-5 w-20 rounded-(--radius-pill)" />
                    </div>
                    <div className="mt-2 divide-y">
                        {Array.from({ length: 4 }, (_, cellIndex) => (
                            <div key={cellIndex} className="flex items-center justify-between gap-4 py-3">
                                <Skeleton className="h-3.5 w-1/4" />
                                <Skeleton className="h-4 w-2/5" />
                            </div>
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );

const EntityCardList = <T,>({
    className,
    columns,
    rows,
    getRowKey,
    getStatusColor,
    renderActions,
    phoneCard,
    getGroupLabel,
    getRowActions,
    phoneSwipe,
    onRowOpen,
    selectedKeys,
    onToggleSelected,
    getSelectionLabel,
    emptyMessage,
    loadError,
    onRetry,
    isInitialLoading = false,
    skeletonCardCount = 3,
    hiddenFromClassName = "sm:hidden",
}: EntityCardListProps<T>) => {
    const resolveStatusColor = useResolveStatusColor();
    const idColumn = useMemo(() => columns.find((column) => column.key === idColumnKey), [columns]);
    const titleColumns = useMemo(() => columns.filter((column) => column.cardSlot === "title"), [columns]);
    const badgeColumn = useMemo(() => columns.find((column) => column.cardSlot === "badge"), [columns]);
    const detailColumns = useMemo(
        () =>
            columns.filter(
                (column) => column !== idColumn && column.cardSlot !== "title" && column.cardSlot !== "badge"
            ),
        [columns, idColumn]
    );
    const showIdAboveTitle = idColumn != null && titleColumns.length > 0;
    // Un pannello solo per tutto l'elenco: le azioni si calcolano all'apertura, non per ogni scheda. La riga
    // resta anche a pannello chiuso, perché uscendo mostra ancora il suo contenuto.
    const [menuRow, setMenuRow] = useState<T | null>(null);
    const [isMenuOpen, setIsMenuOpen] = useState(false);
    const openMenu = useCallback((row: T) => {
        setMenuRow(() => row);
        setIsMenuOpen(true);
    }, []);
    // Lette all'inizio dello swipe: le schede sono in `memo` e terrebbero le azioni del loro ultimo render.
    const latest = useRef({ getRowActions, phoneCard, phoneSwipe });
    useEffect(() => {
        latest.current = { getRowActions, phoneCard, phoneSwipe };
    });
    const getSwipeActions = useCallback((row: T): SwipeActions => {
        const { left, right } = latest.current.phoneSwipe ?? {};
        const actions = latest.current.getRowActions?.(row) ?? [];
        const phone = latest.current.phoneCard?.(row).phone;
        const find = (key: string | undefined): RowAction | undefined =>
            key === "call" && phone
                ? {
                      key,
                      label: "Chiama",
                      ariaLabel: "Chiama",
                      icon: Phone,
                      onSelect: () => window.location.assign(formatPhoneHref(phone)),
                  }
                : actions.find((action) => action.key === key);

        return { left: find(left), right: find(right) };
    }, []);

    if (isInitialLoading) {
        return (
            <EntityCardListSkeleton
                count={skeletonCardCount}
                compact={phoneCard != null}
                className={cn(hiddenFromClassName, className)}
            />
        );
    }

    if (rows.length === 0) {
        return (
            <div className={cn("py-6 text-center text-sm text-muted-foreground", hiddenFromClassName, className)}>
                {loadError ? <LoadErrorState message={loadError} onRetry={onRetry} /> : emptyMessage}
            </div>
        );
    }

    if (phoneCard) {
        const menuCard = menuRow ? phoneCard(menuRow) : null;

        return (
            <div className={cn("flex flex-col gap-2.5", hiddenFromClassName, className)}>
                {rows.map((row, index) => {
                    const group = getGroupLabel?.(row);
                    const startsGroup =
                        group !== undefined && (index === 0 || getGroupLabel?.(rows[index - 1]) !== group);

                    return (
                        <Fragment key={getRowKey(row)}>
                            {startsGroup ? (
                                <h2 className="px-0.5 text-sm font-medium text-muted-foreground not-first:pt-2">
                                    {group}
                                </h2>
                            ) : null}
                            <CompactCard
                                row={row}
                                phoneCard={phoneCard}
                                badgeColumn={badgeColumn}
                                statusColor={resolveStatusColor(getStatusColor?.(row))}
                                isGrouped={group !== undefined}
                                onRowOpen={onRowOpen}
                                onOpenMenu={getRowActions && getRowActions(row).length > 0 ? openMenu : undefined}
                                getSwipeActions={phoneSwipe ? getSwipeActions : undefined}
                                rowKey={getRowKey(row)}
                                isSelected={selectedKeys ? selectedKeys.has(getRowKey(row)) : undefined}
                                onToggleSelected={onToggleSelected}
                                selectionLabel={getSelectionLabel?.(row)}
                            />
                        </Fragment>
                    );
                })}
                <PhoneActionsSheet
                    open={isMenuOpen}
                    onOpenChange={setIsMenuOpen}
                    title={menuCard?.title ?? ""}
                    description={menuCard?.lines.flat().filter(Boolean).join(" · ")}
                    actions={menuRow && getRowActions ? getRowActions(menuRow) : []}
                />
            </div>
        );
    }

    return (
        <div className={cn("flex flex-col gap-3", hiddenFromClassName, className)}>
            {rows.map((row) => {
                const rowKey = getRowKey(row);

                return (
                    <EntityCard
                        key={rowKey}
                        row={row}
                        rowKey={rowKey}
                        idColumn={idColumn}
                        titleColumns={titleColumns}
                        badgeColumn={badgeColumn}
                        detailColumns={detailColumns}
                        showIdAboveTitle={showIdAboveTitle}
                        statusColor={resolveStatusColor(getStatusColor?.(row))}
                        renderActions={renderActions}
                        onRowOpen={onRowOpen}
                        isSelected={selectedKeys ? selectedKeys.has(rowKey) : undefined}
                        onToggleSelected={onToggleSelected}
                        selectionLabel={getSelectionLabel?.(row)}
                    />
                );
            })}
        </div>
    );
};

export default EntityCardList;
