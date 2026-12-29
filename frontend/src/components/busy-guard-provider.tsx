import { useCallback, useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { FocusScope } from "@radix-ui/react-focus-scope";
import { hideOthers } from "@radix-ui/primitive";
import {
    Circle,
    CircleCheck,
    CircleX,
    Clock,
    Copy,
    Database,
    Download,
    Info,
    Loader2,
    RotateCcw,
    TriangleAlert,
    Check,
    type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { BusyGuardContext, type BusyGuardKind, type BusyGuardState } from "@/components/busy-guard-context";
import { cn } from "@/lib/utils";

const kindIcons: Record<BusyGuardKind, LucideIcon> = {
    update: Download,
    backup: Database,
    restore: RotateCcw,
};

/** Inizio e fine di ogni passo, in millisecondi: per i secondi accanto a ciascuno. */
type StepTimes = Record<string, { start: number; end?: number }>;

const formatElapsed = (ms: number) => {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

const formatStepSeconds = (ms: number) => `${Math.max(0, Math.round(ms / 1000))} s`;

/**
 * L'indice del passo attivo. `null` è esplicito e diverso da "nessuna chiave nota ancora arrivata"
 * (`undefined`, o una stringa che non combacia con nessuno step): significa "oltre l'ultimo
 * passo", cioè tutto fatto. Chi chiama lo usa per dire "operazione riuscita" senza dover inventare
 * una fase finta solo per spuntare anche l'ultima. Vedi updateSettingsPanel.tsx.
 */
const getActiveIndex = (busy: BusyGuardState) =>
    !busy.steps
        ? -1
        : busy.activeStepKey === null
          ? busy.steps.length
          : busy.steps.findIndex((s) => s.key === busy.activeStepKey);

const BusySteps = ({ busy, stepTimes, now }: { busy: BusyGuardState; stepTimes: StepTimes; now: number }) => {
    const { steps } = busy;

    if (!steps || steps.length === 0) {
        return null;
    }

    const activeIndex = getActiveIndex(busy);
    const failed = busy.outcome?.status === "error";

    return (
        <ol className="grid gap-0.5 text-left">
            {steps.map((step, index) => {
                const isDone = index < activeIndex;
                const isActive = index === activeIndex;
                const status = isDone ? "done" : isActive ? (failed ? "failed" : "active") : "pending";
                const times = stepTimes[step.key];
                const seconds = times ? formatStepSeconds((times.end ?? now) - times.start) : null;

                return (
                    <li
                        key={step.key}
                        aria-current={isActive ? "step" : undefined}
                        data-status={status}
                        className={cn(
                            "grid grid-cols-[auto_1fr_auto] items-start gap-x-2.5 py-1 text-sm",
                            isActive
                                ? "font-medium text-foreground"
                                : isDone
                                  ? "text-foreground"
                                  : "text-muted-foreground"
                        )}
                    >
                        {isDone ? (
                            <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ) : isActive && failed ? (
                            <CircleX className="mt-0.5 size-4 shrink-0 text-destructive" />
                        ) : isActive && !busy.outcome ? (
                            <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
                        ) : (
                            <Circle className="mt-0.5 size-4 shrink-0" />
                        )}
                        <span>
                            {step.label}
                            {isActive && busy.detail && !busy.outcome ? (
                                <span
                                    data-testid="busy-detail"
                                    className="block text-xs font-normal break-words text-muted-foreground"
                                >
                                    {busy.detail}
                                </span>
                            ) : null}
                        </span>
                        <span className="text-xs font-normal text-muted-foreground tabular-nums">
                            {(isDone || (isActive && !busy.outcome)) && seconds ? seconds : null}
                        </span>
                    </li>
                );
            })}
        </ol>
    );
};

/** La barra: i passi fatti più la frazione di quello attivo, se chi chiama la conosce. */
const BusyProgress = ({ busy }: { busy: BusyGuardState }) => {
    const { steps } = busy;

    if (!steps || steps.length === 0 || busy.outcome) {
        return null;
    }

    const activeIndex = Math.max(0, getActiveIndex(busy));
    const fraction =
        busy.progress && busy.progress.total > 0
            ? Math.min(1, Math.max(0, busy.progress.current / busy.progress.total))
            : 0;
    const percent = Math.round(Math.min(1, (activeIndex + fraction) / steps.length) * 100);

    return (
        <div className="grid gap-1">
            <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent}
                aria-label="Avanzamento"
                className="h-1.5 overflow-hidden rounded-(--radius-pill) bg-muted"
            >
                <div
                    className="h-full rounded-(--radius-pill) bg-primary transition-[width] duration-500"
                    style={{ width: `${percent}%` }}
                />
            </div>
            <p className="text-xs text-muted-foreground">
                Passo {Math.min(activeIndex + 1, steps.length)} di {steps.length}
            </p>
        </div>
    );
};

const BusyCard = ({
    busy,
    elapsed,
    stepTimes,
    now,
    onClose,
}: {
    busy: BusyGuardState;
    elapsed: number;
    stepTimes: StepTimes;
    now: number;
    onClose: () => void;
}) => {
    const Icon = busy.kind ? kindIcons[busy.kind] : Loader2;
    const { outcome } = busy;

    const handleCopy = async () => {
        const text = [outcome?.title, outcome?.message].filter(Boolean).join("\n");

        try {
            await navigator.clipboard.writeText(text);
            toast.success("Dettagli copiati");
        } catch {
            toast.error("Impossibile copiare i dettagli");
        }
    };

    if (outcome?.status === "success") {
        return (
            <div className="grid justify-items-center gap-1 py-2 text-center">
                <div className="mb-2 flex size-14 items-center justify-center rounded-(--radius-pill) bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    <Check className="size-7" />
                </div>
                <p className="text-lg font-semibold">{outcome.title}</p>
                {outcome.message ? (
                    <p className="text-sm break-words text-muted-foreground">{outcome.message}</p>
                ) : null}
                <p className="mt-2 text-xs text-muted-foreground">Durata totale {formatElapsed(elapsed)}</p>
                {outcome.dismissible ? (
                    <Button type="button" variant="outline" className="mt-3" onClick={onClose} autoFocus>
                        Chiudi
                    </Button>
                ) : null}
            </div>
        );
    }

    return (
        <div className="grid gap-4">
            {outcome?.status === "error" ? (
                <div className="flex items-start gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-(--radius-pill) bg-destructive/15 text-destructive">
                        <TriangleAlert className="size-5" />
                    </div>
                    <div className="min-w-0">
                        <p className="text-lg font-semibold">{outcome.title}</p>
                        {outcome.message ? (
                            <p className="text-sm break-words whitespace-pre-line text-muted-foreground">
                                {outcome.message}
                            </p>
                        ) : null}
                    </div>
                </div>
            ) : (
                <div className="flex items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/12 text-primary">
                        <Icon className={cn("size-5", !busy.kind && "animate-spin")} />
                    </div>
                    <div className="min-w-0 flex-1">
                        <p className="text-lg leading-tight font-semibold">{busy.title}</p>
                        {busy.subtitle ? <p className="text-sm text-muted-foreground">{busy.subtitle}</p> : null}
                    </div>
                    <span
                        className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground tabular-nums"
                        aria-label={`Tempo trascorso ${formatElapsed(elapsed)}`}
                    >
                        <Clock className="size-4" />
                        {formatElapsed(elapsed)}
                    </span>
                </div>
            )}

            <BusyProgress busy={busy} />
            <BusySteps busy={busy} stepTimes={stepTimes} now={now} />

            {/* Senza passi e senza esito, una barra che scorre: qualcosa si muove anche quando il
                server non dice a che punto è. */}
            {!busy.outcome && (!busy.steps || busy.steps.length === 0) ? (
                <div className="h-1.5 overflow-hidden rounded-(--radius-pill) bg-muted" aria-hidden="true">
                    <div
                        data-slot="spinner"
                        className="h-full w-1/3 animate-[busy-indeterminate_1.4s_ease-in-out_infinite] rounded-(--radius-pill) bg-primary"
                    />
                </div>
            ) : null}

            {outcome?.dismissible ? (
                <div className="flex flex-wrap justify-end gap-2">
                    <Button type="button" variant="outline" onClick={() => void handleCopy()}>
                        <Copy className="size-4" />
                        Copia dettagli
                    </Button>
                    <Button type="button" onClick={onClose} autoFocus>
                        Chiudi
                    </Button>
                </div>
            ) : busy.description ? (
                <p className="flex gap-2 border-t pt-3 text-xs leading-relaxed text-muted-foreground">
                    <Info className="mt-0.5 size-3.5 shrink-0" />
                    <span>{busy.description}</span>
                </p>
            ) : null}
        </div>
    );
};

/** Quello che uno screen reader deve sentire da solo: la fase e l'esito, non il cronometro. */
const getAnnouncement = ({ outcome, steps, activeStepKey }: BusyGuardState) =>
    outcome
        ? [outcome.title, outcome.message].filter(Boolean).join(". ")
        : (steps?.find((step) => step.key === activeStepKey)?.label ?? "");

/**
 * La finestra sopra a tutto. È modale come i dialoghi dell'app (`ui/dialog.tsx`): il focus ci entra e
 * non ne esce, e il resto della pagina è nascosto agli screen reader. Sta in un portale perché un
 * dialogo aperto (la conferma del ripristino) nasconde tutto `#root`, e dentro lì sparirebbe con lui.
 * `data-slot` e `data-state` sono quelli dei dialoghi: Ctrl+K e i clic la riconoscono come tale.
 */
const BusyOverlay = ({
    busy,
    onClose,
    children,
}: {
    busy: BusyGuardState;
    onClose: () => void;
    children: ReactNode;
}) => {
    const overlayRef = useRef<HTMLDivElement>(null);

    useEffect(() => (overlayRef.current ? hideOthers(new Set([overlayRef.current]), document.body) : undefined), []);

    const handleEscape = useEffectEvent((event: KeyboardEvent) => {
        if (event.key !== "Escape") {
            return;
        }

        event.stopPropagation();

        if (busy.outcome?.dismissible) {
            onClose();
        }
    });

    // Su `window` e in cattura, prima di Radix che ascolta su `document`: altrimenti Esc chiudeva il
    // dialogo rimasto sotto, o vi apriva la domanda sulle modifiche non salvate, dietro la finestra.
    useEffect(() => {
        const listener = (event: KeyboardEvent) => handleEscape(event);
        window.addEventListener("keydown", listener, true);
        return () => window.removeEventListener("keydown", listener, true);
    }, []);

    return createPortal(
        <FocusScope asChild loop trapped>
            <div
                ref={overlayRef}
                data-slot="dialog-content"
                data-state="open"
                role="alertdialog"
                aria-modal="true"
                aria-label={busy.outcome?.title ?? busy.title}
                className="fixed inset-0 z-[60] flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm outline-none"
            >
                <div className="w-full max-w-md rounded-2xl border bg-card p-6 text-card-foreground shadow-lg">
                    {children}
                </div>
                <div className="sr-only" aria-live="assertive">
                    {getAnnouncement(busy)}
                </div>
            </div>
        </FocusScope>,
        document.body
    );
};

type BusyView = {
    busy: BusyGuardState;
    /** Quando è comparsa la finestra, e quando è arrivato l'esito: il cronometro si ferma lì. */
    startedAt: number;
    endedAt: number | null;
    stepTimes: StepTimes;
};

/**
 * Il nuovo stato della finestra a partire dal precedente: registra i tempi di ogni passo nello
 * stesso punto in cui cambia `busy`, così non serve un effect che li ricostruisca dopo.
 */
const nextView = (prev: BusyView | null, busy: BusyGuardState | null): BusyView | null => {
    if (!busy) {
        return null;
    }

    const at = Date.now();
    const startedAt = prev?.startedAt ?? at;
    const endedAt = prev?.endedAt ?? (busy.outcome ? at : null);
    const stepTimes: StepTimes = { ...(prev?.stepTimes ?? {}) };

    if (busy.steps) {
        const activeIndex = getActiveIndex(busy);

        // Ogni passo prima di quello attivo è finito; quello attivo è cominciato. Un passo
        // saltato (il polling non l'ha mai visto) resta senza tempi: meglio niente che un numero
        // inventato.
        busy.steps.forEach((step, index) => {
            const current = stepTimes[step.key];
            const isClosing = index < activeIndex || (index === activeIndex && busy.outcome);

            if (isClosing && current && current.end === undefined) {
                stepTimes[step.key] = { ...current, end: at };
            } else if (index === activeIndex && !current && !busy.outcome) {
                stepTimes[step.key] = { start: at };
            }
        });
    }

    return { busy, startedAt, endedAt, stepTimes };
};

export const BusyGuardProvider = ({ children }: { children: ReactNode }) => {
    const [view, setView] = useState<BusyView | null>(null);
    // Specchio sincrono dello stato, aggiornato nello stesso istante in cui viene chiamato
    // `setBusy` invece che al giro di render successivo. L'aggiornamento e useUpdateWatcher
    // chiamano `setBusy(null)` e poi `window.location.reload()` sulla riga dopo, senza un
    // `await` in mezzo: l'effect sotto si accorgerebbe del nuovo stato solo al render
    // successivo, cioè dopo che il reload ha già fatto scattare `beforeunload` — bug osservato,
    // il ricaricamento veniva bloccato dalla conferma nativa del browser proprio a fine
    // aggiornamento riuscito.
    const viewRef = useRef<BusyView | null>(null);
    const [now, setNow] = useState(() => Date.now());

    const setBusy = useCallback(
        (next: BusyGuardState | null | ((prev: BusyGuardState | null) => BusyGuardState | null)) => {
            // La forma a funzione si risolve subito contro `viewRef`, non dentro l'updater di
            // React: chi chiama può così sapere, sulla riga dopo, cosa ha deciso (useUpdateWatcher
            // non ricarica la pagina se la finestra mostra un esito da leggere).
            const busy = typeof next === "function" ? next(viewRef.current?.busy ?? null) : next;
            const resolved = nextView(viewRef.current, busy);
            viewRef.current = resolved;
            setView(resolved);
        },
        []
    );

    const isRunning = Boolean(view && !view.busy.outcome);

    useEffect(() => {
        if (!isRunning) {
            return;
        }

        const intervalId = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(intervalId);
    }, [isRunning]);

    useEffect(() => {
        // Alcune operazioni (aggiornamento, ripristino database) lasciano l'app in uno
        // stato inconsistente se interrotte: evitiamo che l'utente chiuda o ricarichi la scheda.
        // Con un esito l'operazione è finita: non c'è più niente da proteggere.
        // Registrato una sola volta: legge sempre lo stato più recente da `viewRef`.
        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            if (!viewRef.current || viewRef.current.busy.outcome) {
                return;
            }

            event.preventDefault();
            event.returnValue = "";
        };

        window.addEventListener("beforeunload", handleBeforeUnload);
        return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    }, []);

    // `now` scatta ogni secondo solo mentre si lavora: al primo render dopo la comparsa può
    // essere più vecchio dell'inizio, e il cronometro non deve andare sotto zero.
    const clock = view ? (view.endedAt ?? Math.max(now, view.startedAt)) : now;

    return (
        <BusyGuardContext.Provider value={{ setBusy }}>
            {children}
            {view ? (
                <BusyOverlay busy={view.busy} onClose={() => setBusy(null)}>
                    <BusyCard
                        busy={view.busy}
                        elapsed={clock - view.startedAt}
                        stepTimes={view.stepTimes}
                        now={clock}
                        onClose={() => setBusy(null)}
                    />
                </BusyOverlay>
            ) : null}
        </BusyGuardContext.Provider>
    );
};
