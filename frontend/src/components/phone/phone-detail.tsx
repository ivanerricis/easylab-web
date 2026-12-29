import { DetailHeader } from "@/components/detail-header";
import PhoneActionsSheet from "@/components/phone/phone-actions-sheet";
import type { RowAction } from "@/components/row-actions";
import TableActionButton from "@/components/table-action-button";
import { cn } from "@/lib/utils";
import { EllipsisVertical, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

/** I pezzi delle schede sul telefono (intervento e cliente): intestazione col menu ⋮, riquadro in cima, sezioni, barra. */

export const phonePanelClassName = "rounded-xl border bg-card px-4 text-card-foreground shadow-xs";

type PhoneDetailHeaderProps = {
    /** La scritta breve accanto alla freccia: «#1206», il nome del cliente. */
    label: string;
    onBack: () => void;
    actions: RowAction[];
};

export const PhoneDetailHeader = ({ label, onBack, actions }: PhoneDetailHeaderProps) => {
    const [isMenuOpen, setIsMenuOpen] = useState(false);

    return (
        <>
            <DetailHeader
                title={label}
                hideTitleOnMobile
                onBack={onBack}
                phone={{
                    label,
                    actions: (
                        <TableActionButton
                            size="icon-lg"
                            variant="ghost"
                            aria-label="Altre azioni"
                            aria-haspopup="dialog"
                            onClick={() => setIsMenuOpen(true)}
                        >
                            <EllipsisVertical className="size-5" />
                        </TableActionButton>
                    ),
                }}
            />
            <PhoneActionsSheet open={isMenuOpen} onOpenChange={setIsMenuOpen} title={label} actions={actions} />
        </>
    );
};

export type PhoneQuickAction = { label: string; icon: LucideIcon } & ({ href: string } | { onClick: () => void });

const quickActionClassName =
    "flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-lg bg-primary/10 px-1 text-sm font-medium text-primary-text focus-outline outline-none active:bg-primary/20 [&_svg]:size-5";

/** Le tre cose che si fanno con la scheda in mano: chiamare, scrivere, stampare. */
export const PhoneQuickActions = ({ actions }: { actions: PhoneQuickAction[] }) => (
    <div className="grid auto-cols-fr grid-flow-col gap-2">
        {actions.map((action) => {
            const content = (
                <>
                    <action.icon aria-hidden="true" />
                    {action.label}
                </>
            );

            return "href" in action ? (
                <a key={action.label} href={action.href} className={quickActionClassName}>
                    {content}
                </a>
            ) : (
                <button key={action.label} type="button" onClick={action.onClick} className={quickActionClassName}>
                    {content}
                </button>
            );
        })}
    </div>
);

/** Una sezione: il titolo piccolo fuori, il contenuto nel riquadro. */
export const PhoneSection = ({
    title,
    className,
    children,
}: {
    title: string;
    className?: string;
    children: ReactNode;
}) => (
    <section>
        <h2 className="mb-1.5 px-0.5 text-sm font-medium text-muted-foreground">{title}</h2>
        <div className={cn(phonePanelClassName, "py-3", className)}>{children}</div>
    </section>
);

/**
 * I pulsanti della scheda al posto della barra di navigazione, che si nasconde finché c'è questa
 * (`data-phone-action-bar`, vedi `PhoneNav`): stanno nello stesso punto, e sulla scheda servono questi.
 */
export const PhoneActionBar = ({ children }: { children: ReactNode }) => (
    <div
        data-phone-action-bar
        className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-linear-to-t from-background from-25% to-transparent px-3 pt-10 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
    >
        <div className="pointer-events-auto mx-auto flex max-w-md gap-2 *:h-13 *:min-w-0 *:rounded-(--radius-pill) *:px-3 *:text-base *:shadow-lg">
            {children}
        </div>
    </div>
);
