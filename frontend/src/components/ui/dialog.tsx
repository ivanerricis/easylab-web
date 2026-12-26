import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
// Le stesse copie che usa Radix (versione fissa in `package.json`, uguale a quella che
// `@radix-ui/react-dialog` dichiara): la pila dei `FocusScope` e i contatori di `hideOthers` sono
// a livello di modulo, e con due copie i dialoghi annidati e le `Select` non si passerebbero più il
// focus a vicenda. `hideOthers` è di `@radix-ui/primitive` e non più del pacchetto `aria-hidden`, che Radix non
// usa più: con due contatori, un pannello che si chiudeva mentre un dialogo si apriva lasciava la pagina
// nascosta agli screen reader per sempre.
import { FocusScope } from "@radix-ui/react-focus-scope";
import { hideOthers } from "@radix-ui/primitive";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { XIcon } from "lucide-react";

/** Se il dialogo è aperto: serve all'overlay, che è nostro e non di Radix (vedi `Dialog`). */
const DialogOpenContext = React.createContext(false);

/**
 * Il dialogo è modale, ma non con la modalità modale di Radix (`modal` qui non si passa).
 * All'apertura quella mette `pointer-events: none` sul body e blocca lo scorrimento con un
 * attributo e una regola sul body (che porta anche una variabile CSS): sono proprietà che si
 * ereditano, e il focus sul primo campo costringeva il browser a ricalcolare subito lo stile di
 * tutta la pagina sotto, tabella compresa. Su "Nuovo cliente" erano 380 ms di blocco su 670 con la
 * CPU rallentata 4 volte, e in proporzione su tutti i dialoghi; togliendone uno solo non cambiava
 * niente, perché bastava l'altro a rifare il ricalcolo.
 *
 * Il comportamento modale lo rifà `DialogContent`, senza toccare il body: l'overlay copre la pagina
 * e prende i clic (e un clic lì chiude il dialogo, come prima), il focus resta chiuso nel dialogo,
 * il resto della pagina è `aria-hidden` per gli screen reader (quello costa 2 ms, resta). Il blocco
 * dello scorrimento non serve: il documento non scorre mai, scorre il `main` del layout, che sta
 * sotto l'overlay e non riceve la rotella.
 */
function Dialog({
    open: openProp,
    defaultOpen = false,
    onOpenChange,
    ...props
}: Omit<React.ComponentProps<typeof DialogPrimitive.Root>, "modal">) {
    // Lo stato serve anche qui (per l'overlay), quindi si tiene anche quando il dialogo non è
    // controllato (`DialogTrigger` senza `open`).
    const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
    const open = openProp ?? uncontrolledOpen;

    const handleOpenChange = (nextOpen: boolean) => {
        if (openProp === undefined) {
            setUncontrolledOpen(nextOpen);
        }

        onOpenChange?.(nextOpen);
    };

    return (
        <DialogOpenContext.Provider value={open}>
            <DialogPrimitive.Root
                data-slot="dialog"
                {...props}
                open={open}
                onOpenChange={handleOpenChange}
                modal={false}
            />
        </DialogOpenContext.Provider>
    );
}

/** Nasconde agli screen reader tutto quello che non è il dialogo finché è montato. */
function HideOthers({ targetRef }: { targetRef: React.RefObject<HTMLElement | null> }) {
    React.useEffect(() => {
        const target = targetRef.current;
        return target ? hideOthers(new Set([target]), document.body) : undefined;
    }, [targetRef]);

    return null;
}

function DialogTrigger({ ...props }: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
    return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />;
}

function DialogPortal({ ...props }: React.ComponentProps<typeof DialogPrimitive.Portal>) {
    return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />;
}

function DialogClose({ ...props }: React.ComponentProps<typeof DialogPrimitive.Close>) {
    return <DialogPrimitive.Close data-slot="dialog-close" {...props} />;
}

/**
 * Un `div` nostro: l'overlay di Radix esiste solo in modalità modale (vedi `Dialog`). Il `Portal`
 * lo tiene montato finché finisce l'animazione d'uscita, che parte da `data-state="closed"`.
 */
function DialogOverlay({ className, ...props }: React.ComponentProps<"div">) {
    const open = React.useContext(DialogOpenContext);

    return (
        <div
            data-slot="dialog-overlay"
            data-state={open ? "open" : "closed"}
            aria-hidden="true"
            className={cn(
                "fixed inset-0 isolate z-50 bg-black/30 duration-100 supports-backdrop-filter:backdrop-blur-xs dark:bg-black/60 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
                className
            )}
            {...props}
        />
    );
}

function DialogContent({
    className,
    children,
    showCloseButton = true,
    onOpenAutoFocus,
    onCloseAutoFocus,
    onPointerDownOutside,
    onFocusOutside,
    ref,
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
    showCloseButton?: boolean;
}) {
    const open = React.useContext(DialogOpenContext);
    const contentRef = React.useRef<HTMLDivElement>(null);
    const overlayRef = React.useRef<HTMLDivElement>(null);
    const composedRef = React.useCallback(
        (node: HTMLDivElement | null) => {
            contentRef.current = node;

            if (typeof ref === "function") {
                ref(node);
            } else if (ref) {
                ref.current = node;
            }
        },
        [ref]
    );
    // Alla chiusura Radix riporta il focus sul `DialogTrigger`; ma nell'app quasi tutti i
    // dialoghi sono controllati (`open` + un pulsante qualunque che lo apre), non c'è un trigger
    // e il focus finiva sul `body`: chi usa la tastiera ripartiva dall'inizio della pagina.
    // Qui si ricorda l'elemento che aveva il focus all'apertura e ci si torna, se esiste ancora.
    // Si legge in `onOpenAutoFocus`, che Radix chiama prima di spostare il focus nel dialogo, e
    // non al render: questo componente si disegna anche a dialogo chiuso, e al primo render il
    // focus era ancora sul `body`. Se il focus è su una voce di menu (il dialogo l'ha aperto il
    // menu ⋯ di una riga) ci si ricorda del pulsante che ha aperto il menu: la voce sparisce con
    // il menu, e da quando i menu non sono più modali (vedi `DropdownMenu`) il focus all'apertura
    // del dialogo è ancora lì. Radix lega il menu al suo pulsante con `aria-labelledby`. Se
    // l'elemento nel frattempo è sparito resta il comportamento di Radix.
    const returnFocusRef = React.useRef<Element | null>(null);

    const handleOpenAutoFocus = (event: Event) => {
        const active = document.activeElement;
        const menuTriggerId = active?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
        returnFocusRef.current = (menuTriggerId && document.getElementById(menuTriggerId)) || active;
        onOpenAutoFocus?.(event);
    };

    const handleCloseAutoFocus = (event: Event) => {
        onCloseAutoFocus?.(event);

        if (event.defaultPrevented) {
            return;
        }

        const target = returnFocusRef.current;

        if (target instanceof HTMLElement && target !== document.body && target.isConnected) {
            event.preventDefault();
            target.focus({ preventScroll: true });
        }
    };

    // Le regole che la modalità modale di Radix applicava da sé (vedi `Dialog`). Un clic fuori
    // chiude il dialogo, ma non quando cade:
    // - con il tasto destro (o Ctrl+clic): Radix fa lo stesso nei dialoghi modali;
    // - dentro un altro dialogo o sul suo overlay: è un dialogo aperto da questo (il "+" del
    //   cliente in "Nuovo intervento"), che sta sopra. In modalità modale il clic non arrivava
    //   nemmeno; qui senza questa regola chiudeva anche il dialogo sotto;
    // - su un avviso (sonner), che sta sopra l'overlay: chiudere il messaggio non è chiudere il
    //   dialogo.
    const handlePointerDownOutside: NonNullable<typeof onPointerDownOutside> = (event) => {
        onPointerDownOutside?.(event);

        const originalEvent = event.detail.originalEvent;

        if (originalEvent.button === 2 || (originalEvent.button === 0 && originalEvent.ctrlKey)) {
            event.preventDefault();
            return;
        }

        const target = event.target;

        if (!(target instanceof Element)) {
            return;
        }

        const overlay = target.closest('[data-slot="dialog-overlay"]');

        if (
            target.closest('[data-slot="dialog-content"]') ||
            (overlay && overlay !== overlayRef.current) ||
            target.closest("[data-sonner-toaster]")
        ) {
            event.preventDefault();
        }
    };

    // Il focus che esce dal dialogo non lo chiude: succede quando si apre un dialogo sopra questo,
    // o un menu a tendina portato fuori dal DOM del dialogo. Anche questo lo faceva Radix.
    const handleFocusOutside: NonNullable<typeof onFocusOutside> = (event) => {
        onFocusOutside?.(event);
        event.preventDefault();
    };

    // `max-h` e `overflow-y-auto`: un dialogo più alto dello schermo, centrato con
    // `-translate-y-1/2`, usciva sopra e sotto e la parte fuori non si raggiungeva (la pagina
    // sotto non scorre mentre il dialogo è aperto). `CustomDialog` fa di meglio (scorre
    // solo il corpo, con titolo e pulsanti fermi); questo è il paracadute per gli altri.
    // `FocusScope` chiude il focus nel dialogo (Tab dall'ultimo pulsante torna al primo campo),
    // sullo stesso elemento di quello di Radix, che senza modalità modale non lo trattiene. Il
    // focus d'apertura e quello di chiusura restano a Radix (gli `Auto Focus` qui sotto).
    return (
        <DialogPortal>
            <DialogOverlay ref={overlayRef} />
            <FocusScope
                asChild
                loop
                trapped={open}
                onMountAutoFocus={preventDefault}
                onUnmountAutoFocus={preventDefault}
            >
                <DialogPrimitive.Content
                    ref={composedRef}
                    data-slot="dialog-content"
                    aria-modal="true"
                    className={cn(
                        "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-6 overflow-y-auto overscroll-contain rounded-xl bg-popover p-6 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-md data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
                        className
                    )}
                    onOpenAutoFocus={handleOpenAutoFocus}
                    onCloseAutoFocus={handleCloseAutoFocus}
                    onPointerDownOutside={handlePointerDownOutside}
                    onFocusOutside={handleFocusOutside}
                    {...props}
                >
                    <HideOthers targetRef={contentRef} />
                    {children}
                    {showCloseButton && (
                        // Solo l'etichetta `sr-only`: con anche un tooltip "Chiudi" gli screen reader
                        // lo leggevano due volte (nome e descrizione).
                        <DialogPrimitive.Close data-slot="dialog-close" asChild>
                            <Button
                                variant="ghost"
                                className="absolute top-4 right-4 pointer-coarse:top-2.5 pointer-coarse:right-2.5"
                                size="icon-sm"
                            >
                                <XIcon />
                                <span className="sr-only">Chiudi</span>
                            </Button>
                        </DialogPrimitive.Close>
                    )}
                </DialogPrimitive.Content>
            </FocusScope>
        </DialogPortal>
    );
}

const preventDefault = (event: Event) => event.preventDefault();

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
    return <div data-slot="dialog-header" className={cn("flex flex-col gap-2", className)} {...props} />;
}

function DialogFooter({
    className,
    showCloseButton = false,
    children,
    ...props
}: React.ComponentProps<"div"> & {
    showCloseButton?: boolean;
}) {
    return (
        <div
            data-slot="dialog-footer"
            className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
            {...props}
        >
            {children}
            {showCloseButton && (
                <DialogPrimitive.Close asChild>
                    <Button variant="outline">Chiudi</Button>
                </DialogPrimitive.Close>
            )}
        </div>
    );
}

function DialogTitle({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Title>) {
    return (
        <DialogPrimitive.Title
            data-slot="dialog-title"
            className={cn("font-heading leading-none font-medium", className)}
            {...props}
        />
    );
}

function DialogDescription({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Description>) {
    return (
        <DialogPrimitive.Description
            data-slot="dialog-description"
            className={cn(
                "text-sm [overflow-wrap:anywhere] text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
                className
            )}
            {...props}
        />
    );
}

export {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogOverlay,
    DialogPortal,
    DialogTitle,
    DialogTrigger,
};
