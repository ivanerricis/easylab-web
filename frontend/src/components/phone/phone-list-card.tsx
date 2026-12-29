import StatusBadge from "@/components/status-badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Skeleton } from "@/components/ui/skeleton";
import type { PhoneCard } from "@/lib/phoneCards";
import { formatPhoneHref } from "@/lib/phoneLink";
import { statusStyles, type StatusColor } from "@/lib/statusColors";
import { cn } from "@/lib/utils";
import { EllipsisVertical, Phone } from "lucide-react";
import { useId, type ReactNode } from "react";

const cardClassName = "relative overflow-hidden rounded-xl border bg-card text-card-foreground shadow-xs";
const iconButtonClassName =
    "relative z-10 flex size-11 cursor-pointer items-center justify-center rounded-(--radius-pill) text-primary-text outline-none active:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring) [&_svg]:size-5";

type PhoneListCardProps = {
    card: PhoneCard;
    /** Lo stato, nella pillola colorata, e la parola che lo introduce per i lettori di schermo. */
    badge?: ReactNode;
    badgeLabel?: string;
    badgeColor?: StatusColor;
    statusColor?: StatusColor;
    /** `h3` sotto l'intestazione di un gruppo, altrimenti `h2`. */
    heading?: "h2" | "h3";
    onOpen?: () => void;
    onOpenMenu?: () => void;
    /** Con la selezione multipla: la casella a sinistra. `undefined` = elenco senza selezione. */
    isSelected?: boolean;
    onToggleSelected?: () => void;
    selectionLabel?: string;
};

/**
 * La scheda corta degli elenchi sul telefono: nome e stato, le righe di informazioni, il pulsante che
 * chiama e i tre puntini con le azioni. Quella di prima era alta quasi 400px e ne stavano due per schermata.
 *
 * Come nella scheda lunga, si apre da un pulsante vero steso su tutta la superficie, che prende il nome dal
 * titolo; i due pulsanti gli stanno sopra (`z-10`).
 */
const PhoneListCard = ({
    card,
    badge,
    badgeLabel,
    badgeColor,
    statusColor,
    heading: Heading = "h2",
    onOpen,
    onOpenMenu,
    isSelected,
    onToggleSelected,
    selectionLabel = "Seleziona riga",
}: PhoneListCardProps) => {
    const titleId = useId();
    const isSelectable = isSelected !== undefined;
    const Icon = card.icon?.component;
    const lines = card.lines.map((parts) => parts.filter(Boolean).join(" · ")).filter(Boolean);

    return (
        <article className={cn(cardClassName, onOpen && "active:bg-muted/40")}>
            {statusColor ? (
                <span
                    aria-hidden="true"
                    className={cn("absolute inset-y-0 left-0 w-1.5", statusStyles[statusColor].stripe)}
                />
            ) : null}
            {onOpen ? (
                <button
                    type="button"
                    aria-labelledby={titleId}
                    onClick={onOpen}
                    className="absolute inset-0 cursor-pointer outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring)"
                />
            ) : null}
            {isSelectable ? (
                // Il bersaglio è tutta la fascia sinistra della scheda, non i 16px della casella.
                <Checkbox
                    checked={isSelected}
                    onCheckedChange={() => onToggleSelected?.()}
                    aria-label={selectionLabel}
                    className="absolute top-1/2 left-4 z-10 size-5 -translate-y-1/2 after:-inset-x-4 after:-inset-y-6"
                />
            ) : null}
            <div className={cn("py-2.5 pr-1.5 pl-4", isSelectable && "pl-13")}>
                <div className="flex items-start justify-between gap-3 pr-2">
                    <Heading id={titleId} className="line-clamp-2 text-base leading-snug font-semibold wrap-anywhere">
                        {Icon ? (
                            <Icon className={cn("mr-2 inline size-5 align-text-bottom", card.icon?.className)} />
                        ) : null}
                        {card.title}
                    </Heading>
                    {card.amount ? (
                        <span
                            className={cn(
                                "shrink-0 text-base leading-snug font-semibold tabular-nums",
                                card.amount.isIncome
                                    ? "text-emerald-700 dark:text-emerald-400"
                                    : "text-destructive-text"
                            )}
                        >
                            {card.amount.value}
                        </span>
                    ) : badge ? (
                        <StatusBadge color={badgeColor ?? statusColor}>
                            {badgeLabel ? <span className="sr-only">{badgeLabel}: </span> : null}
                            {badge}
                        </StatusBadge>
                    ) : null}
                </div>
                <div className="flex items-end justify-between gap-2">
                    <div className="min-w-0 flex-1 self-center text-sm leading-normal text-muted-foreground">
                        {lines.map((line, index) => (
                            <p key={index} className="truncate">
                                {line}
                            </p>
                        ))}
                    </div>
                    {/* I margini negativi tengono i bersagli a 44px senza alzare la scheda. */}
                    <div className="-my-1.5 flex shrink-0">
                        {card.phone ? (
                            <a
                                href={formatPhoneHref(card.phone)}
                                aria-label={`Chiama ${card.title}`}
                                className={iconButtonClassName}
                            >
                                <Phone aria-hidden="true" />
                            </a>
                        ) : null}
                        {onOpenMenu ? (
                            <button
                                type="button"
                                aria-label={`Azioni ${card.title}`}
                                aria-haspopup="dialog"
                                onClick={onOpenMenu}
                                className={iconButtonClassName}
                            >
                                <EllipsisVertical aria-hidden="true" />
                            </button>
                        ) : null}
                    </div>
                </div>
            </div>
        </article>
    );
};

export const PhoneListCardSkeleton = () => (
    <div className={cn(cardClassName, "space-y-2.5 px-4 py-3")}>
        <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-1/2" />
            <Skeleton className="h-5 w-16 rounded-(--radius-pill)" />
        </div>
        <Skeleton className="h-3.5 w-2/5" />
        <Skeleton className="h-3.5 w-1/3" />
    </div>
);

export default PhoneListCard;
