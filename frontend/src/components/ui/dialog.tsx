import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { XIcon } from "lucide-react";

function Dialog({ ...props }: React.ComponentProps<typeof DialogPrimitive.Root>) {
    return <DialogPrimitive.Root data-slot="dialog" {...props} />;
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

function DialogOverlay({ className, ...props }: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
    return (
        <DialogPrimitive.Overlay
            data-slot="dialog-overlay"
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
    ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
    showCloseButton?: boolean;
}) {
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

    // `max-h` e `overflow-y-auto`: un dialogo più alto dello schermo, centrato con
    // `-translate-y-1/2`, usciva sopra e sotto e la parte fuori non si raggiungeva (lo scroll
    // della pagina è bloccato mentre il dialogo è aperto). `CustomDialog` fa di meglio (scorre
    // solo il corpo, con titolo e pulsanti fermi); questo è il paracadute per gli altri.
    return (
        <DialogPortal>
            <DialogOverlay />
            <DialogPrimitive.Content
                data-slot="dialog-content"
                className={cn(
                    "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-6 overflow-y-auto overscroll-contain rounded-xl bg-popover p-6 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-md data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
                    className
                )}
                onOpenAutoFocus={handleOpenAutoFocus}
                onCloseAutoFocus={handleCloseAutoFocus}
                {...props}
            >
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
        </DialogPortal>
    );
}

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
