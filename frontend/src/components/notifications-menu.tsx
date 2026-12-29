import { Fragment, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Bell, CircleCheck, Info, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useNotifications } from "@/components/use-notifications";
import { cn } from "@/lib/utils";

export function NotificationsMenu() {
    const navigate = useNavigate();
    const { sections, badgeCount, dismiss, dismissAll, totalCount } = useNotifications();

    const [isOpen, setIsOpen] = useState(false);
    const contentRef = useRef<HTMLDivElement>(null);

    // Dopo una rimozione il pulsante premuto sparisce dalla pagina e il focus cadrebbe sul body,
    // fuori dal pannello: lo riporto sul pannello, così chi usa la tastiera riparte da lì.
    const handleDismiss = (sourceKey: string, notificationId: string) => {
        dismiss(sourceKey, notificationId);
        contentRef.current?.focus();
    };

    // Il numero sta anche nel nome del pulsante: il pallino rosso si vede soltanto, e chi usa
    // uno screen reader sentiva "Notifiche" sia con zero voci sia con dodici. Qui il numero è
    // quello vero, non il "9+" del pallino, che serve solo a farlo stare nel cerchio.
    const triggerLabel =
        badgeCount === 0 ? "Notifiche" : `Notifiche, ${badgeCount} ${badgeCount === 1 ? "nuova" : "nuove"}`;

    return (
        <Popover open={isOpen} onOpenChange={setIsOpen}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <PopoverTrigger asChild>
                        <Button variant="outline" size="icon-lg" className="relative" aria-label={triggerLabel}>
                            <Bell className="size-5" />
                            {badgeCount > 0 ? (
                                <span
                                    aria-hidden="true"
                                    className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-(--radius-pill) bg-destructive px-1 text-xs font-semibold text-white dark:text-background"
                                >
                                    {badgeCount > 9 ? "9+" : badgeCount}
                                </span>
                            ) : null}
                        </Button>
                    </PopoverTrigger>
                </TooltipTrigger>
                <TooltipContent>Notifiche</TooltipContent>
            </Tooltip>
            {/* Un pannello e non un menu: dentro un menu Radix il Tab è bloccato e si naviga solo con
                le frecce, quindi la X di ogni voce, un pulsante a sé, non era raggiungibile da
                tastiera. Qui ogni voce e ogni X sono pulsanti normali, in ordine di Tab.
                24rem, ma mai più della finestra meno 8px per lato: su telefono (390px) il
                pannello da 384px ancorato al campanello usciva a sinistra. `collisionPadding`
                tiene lo stesso margine quando Radix lo sposta per farlo stare. */}
            <PopoverContent
                ref={contentRef}
                tabIndex={-1}
                align="end"
                collisionPadding={8}
                className="max-h-[min(32rem,var(--radix-popover-content-available-height))] w-[min(24rem,calc(100vw-1rem))] overflow-y-auto p-1"
            >
                {/* Intestazione con il nome del pannello e, se c'è qualcosa, "Rimuovi tutte": il
                    pannello resta aperto e mostra subito "Nessuna notifica". */}
                <div className="flex items-center justify-between gap-2 px-2 py-1">
                    <h2 className="text-sm font-semibold text-foreground">Notifiche</h2>
                    {totalCount > 0 ? (
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-xs text-muted-foreground"
                            onClick={dismissAll}
                        >
                            Rimuovi tutte
                        </Button>
                    ) : null}
                </div>
                <div role="separator" className="-mx-1 my-1 h-px bg-border" />
                {sections.length === 0 ? (
                    <div className="px-3 py-4 text-center text-sm text-muted-foreground">Nessuna notifica.</div>
                ) : (
                    sections.map((section, sectionIndex) => (
                        <Fragment key={section.source.key}>
                            {sectionIndex > 0 ? <div role="separator" className="-mx-1 my-1 h-px bg-border" /> : null}
                            <h3 className="px-2 py-1.5 text-sm font-normal text-muted-foreground">
                                {section.source.label}
                            </h3>
                            {section.notifications.length === 0 ? (
                                <div className="px-3 py-4 text-center text-sm text-muted-foreground">
                                    {section.source.emptyLabel}
                                </div>
                            ) : (
                                section.notifications.map((notification) => {
                                    const { href } = notification;
                                    const body = (
                                        <>
                                            <span
                                                className={cn(
                                                    // Il titolo va a capo invece di spingere fuori il pulsante di chiusura.
                                                    "flex items-start gap-1.5 font-medium whitespace-normal",
                                                    notification.tone === "warning" &&
                                                        !notification.resolved &&
                                                        "text-status-yellow-foreground"
                                                )}
                                            >
                                                {notification.resolved ? (
                                                    <CircleCheck className="mt-0.5 size-3.5 shrink-0 text-status-green-foreground" />
                                                ) : notification.tone === "warning" ? (
                                                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                                                ) : (
                                                    <Info className="mt-0.5 size-3.5 shrink-0 text-primary-text" />
                                                )}
                                                {notification.title}
                                            </span>
                                            {notification.description ? (
                                                <span
                                                    className={cn(
                                                        "block text-xs break-words whitespace-normal text-muted-foreground",
                                                        notification.resolved && "line-through"
                                                    )}
                                                >
                                                    {notification.description}
                                                </span>
                                            ) : null}
                                            {notification.meta ? (
                                                <span className="block text-xs text-muted-foreground/80">
                                                    {notification.meta}
                                                </span>
                                            ) : null}
                                        </>
                                    );

                                    return (
                                        <div
                                            key={notification.id}
                                            className={cn(
                                                // Il bordo a sinistra e la tinta dicono il tipo a colpo d'occhio:
                                                // avviso in ambra (il rosso resta per gli errori e per il contatore),
                                                // voce risolta in verde, le altre nel colore principale.
                                                "flex items-start gap-1 rounded-sm border-l-2 text-sm",
                                                notification.resolved
                                                    ? "border-status-green bg-status-green/5"
                                                    : notification.tone === "warning"
                                                      ? "border-status-yellow bg-status-yellow/10"
                                                      : "border-primary/60"
                                            )}
                                        >
                                            {href ? (
                                                <button
                                                    type="button"
                                                    className="min-w-0 flex-1 cursor-pointer rounded-sm px-2 py-1.5 text-left focus-outline hover:bg-accent"
                                                    onClick={() => {
                                                        setIsOpen(false);
                                                        navigate(href);
                                                    }}
                                                >
                                                    {body}
                                                </button>
                                            ) : (
                                                <div className="min-w-0 flex-1 px-2 py-1.5">{body}</div>
                                            )}
                                            {/* Un pulsante vero e fuori dalla voce, sempre visibile (anche col
                                                solo focus, non solo al passaggio del mouse): 36px col mouse,
                                                44px sul touch. Il nome ripete il titolo, o con tre voci
                                                uguali lo screen reader diceva tre volte "Rimuovi notifica". */}
                                            <Button
                                                type="button"
                                                variant="ghost"
                                                className="size-9 shrink-0 pointer-coarse:size-11"
                                                aria-label={`Rimuovi notifica: ${notification.title}`}
                                                onClick={() => handleDismiss(section.source.key, notification.id)}
                                            >
                                                <X className="size-4" />
                                            </Button>
                                        </div>
                                    );
                                })
                            )}
                        </Fragment>
                    ))
                )}
            </PopoverContent>
        </Popover>
    );
}
