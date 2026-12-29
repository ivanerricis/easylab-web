import type { RowAction } from "@/components/row-actions";
import { cn } from "@/lib/utils";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

export type SwipeActions = { left?: RowAction; right?: RowAction };

/** Oltre questo movimento, e solo se più orizzontale che verticale, è uno swipe e non un tocco. */
const startDistance = 10;
/** Il bordo dello schermo è del gesto «indietro» del telefono. */
const screenEdge = 24;
const returnMs = 200;

const getThreshold = (width: number) => Math.min(120, width * 0.32);

/** Verde per chiamare e ambra per togliere, così le due direzioni non si confondono; il resto nel colore dell'app. */
const actionClassNames: Record<string, string> = {
    call: "bg-emerald-700 text-white",
    remove: "bg-amber-700 text-white",
};

type Swipe = { offset: number; isLeft: boolean; action: RowAction; isArmed: boolean; isReturning: boolean };

/**
 * Lo swipe sulle schede del telefono: trascinando di lato compare l'azione, e parte al rilascio solo se si
 * è andati abbastanza lontano (il nome si accende). La scheda torna sempre al suo posto: se la riga deve
 * sparire lo decide l'elenco quando si ricarica.
 *
 * È una scorciatoia: ogni azione resta anche nei pulsanti della scheda, per chi usa la tastiera o un lettore
 * di schermo. `touch-pan-y` lascia al browser lo scorrimento della pagina: se il gesto è verticale arriva un
 * `pointercancel` e qui non succede niente.
 */
const SwipeableCard = ({ getActions, children }: { getActions: () => SwipeActions; children: ReactNode }) => {
    const [swipe, setSwipe] = useState<Swipe | null>(null);
    const gesture = useRef<{ x: number; y: number; width: number; actions: SwipeActions | null } | null>(null);
    // Dopo uno swipe il browser può mandare lo stesso un click, che aprirebbe la scheda.
    const ignoresClick = useRef(false);
    const returnTimer = useRef<number | undefined>(undefined);

    useEffect(() => () => window.clearTimeout(returnTimer.current), []);

    const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
        ignoresClick.current = false;
        gesture.current = null;

        if (
            event.pointerType === "mouse" ||
            !event.isPrimary ||
            event.clientX < screenEdge ||
            event.clientX > window.innerWidth - screenEdge
        ) {
            return;
        }

        gesture.current = {
            x: event.clientX,
            y: event.clientY,
            width: event.currentTarget.offsetWidth,
            actions: null,
        };
    };

    const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
        const current = gesture.current;

        if (!current || !event.isPrimary) {
            return;
        }

        const distance = event.clientX - current.x;

        if (!current.actions) {
            if (Math.abs(distance) < startDistance || Math.abs(distance) < Math.abs(event.clientY - current.y) * 1.5) {
                return;
            }

            current.actions = getActions();
            ignoresClick.current = true;
            window.clearTimeout(returnTimer.current);
        }

        const isLeft = distance < 0;
        const action = isLeft ? current.actions.left : current.actions.right;

        setSwipe(
            action && !action.disabled
                ? {
                      offset: Math.max(-current.width * 0.6, Math.min(current.width * 0.6, distance)),
                      isLeft,
                      action,
                      isArmed: Math.abs(distance) >= getThreshold(current.width),
                      isReturning: false,
                  }
                : null
        );
    };

    const endGesture = (runsAction: boolean) => {
        gesture.current = null;
        window.clearTimeout(returnTimer.current);
        // Un timer e non `transitionend`, che con le animazioni spente non arriva. Se il click dopo lo swipe non
        // c'è stato, il prossimo (da tastiera o da un lettore di schermo) è voluto e deve passare.
        returnTimer.current = window.setTimeout(() => {
            setSwipe(null);
            ignoresClick.current = false;
        }, returnMs);

        if (!swipe || swipe.isReturning) {
            return;
        }

        setSwipe({ ...swipe, offset: 0, isReturning: true });

        if (runsAction && swipe.isArmed) {
            swipe.action.onSelect();
        }
    };

    const Icon = swipe?.action.icon;

    return (
        <div
            className={cn("relative touch-pan-y touch-pinch-zoom rounded-xl", swipe && "overflow-hidden")}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={(event) => event.isPrimary && endGesture(true)}
            onPointerCancel={(event) => event.isPrimary && endGesture(false)}
            onClickCapture={(event) => {
                if (ignoresClick.current) {
                    ignoresClick.current = false;
                    event.preventDefault();
                    event.stopPropagation();
                }
            }}
        >
            {swipe && Icon ? (
                <div
                    aria-hidden="true"
                    data-swipe-action={swipe.action.key}
                    className={cn(
                        "absolute inset-0 flex items-center",
                        swipe.isLeft && "flex-row-reverse",
                        swipe.isArmed
                            ? (actionClassNames[swipe.action.key] ?? "bg-primary text-primary-foreground")
                            : "bg-muted text-muted-foreground"
                    )}
                >
                    {/* Stretto quanto la soglia: il nome si legge intero già quando si accende. */}
                    <div className="flex w-24 flex-col items-center gap-1 text-center text-xs leading-tight font-medium">
                        <Icon className="size-5" />
                        {swipe.action.label}
                    </div>
                </div>
            ) : null}
            <div
                className={cn(
                    "relative",
                    // Opaca: premuta, la scheda è semitrasparente e si vedrebbe l'azione sotto.
                    swipe && "[&>article]:bg-card!",
                    swipe?.isReturning && "transition-transform duration-200 ease-out"
                )}
                style={swipe ? { transform: `translateX(${swipe.offset}px)` } : undefined}
            >
                {children}
            </div>
        </div>
    );
};

export default SwipeableCard;
