import { useState, type ReactNode } from "react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { settleDialogHistory, useDialogHistoryEntry } from "@/hooks/useDialogHistoryEntry";
import { cn } from "@/lib/utils";

type PhoneSheetProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    description?: ReactNode;
    className?: string;
    /**
     * Riceve `closeThen`: chiude il pannello e poi fa altro (apre un dialogo, cambia pagina). Si aspetta
     * che la voce di cronologia del pannello sia consumata: aprendo subito, quella nuova le si metterebbe
     * sopra e servirebbe un «Indietro» a vuoto per tornare alla pagina di prima.
     */
    children: (closeThen: (next: () => void) => void) => ReactNode;
};

/** Il pannello che sale dal basso sul telefono (Crea, Altro, azioni di una riga). «Indietro» lo chiude, come i dialoghi. */
const PhoneSheet = ({ open, onOpenChange, title, description, className, children }: PhoneSheetProps) => {
    // Se la scelta apre altro il focus è già lì: riportarlo sul pulsante di partenza glielo toglierebbe.
    const [skipFocusRestore, setSkipFocusRestore] = useState(false);

    useDialogHistoryEntry(open, () => {
        onOpenChange(false);
        return false;
    });

    const closeThen = (next: () => void) => {
        setSkipFocusRestore(true);
        onOpenChange(false);
        void settleDialogHistory().then(next);
    };

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side="bottom"
                showCloseButton={false}
                // Il focus va sul pannello, che si presenta col titolo, e non sulla prima voce.
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    setSkipFocusRestore(false);
                    if (event.currentTarget instanceof HTMLElement) {
                        event.currentTarget.focus();
                    }
                }}
                onCloseAutoFocus={(event) => {
                    if (skipFocusRestore) {
                        event.preventDefault();
                    }
                }}
                {...(description ? {} : { "aria-describedby": undefined })}
                className={cn(
                    "max-h-[88dvh] gap-0 overflow-y-auto overscroll-contain rounded-t-3xl px-4 pt-2.5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] outline-none",
                    className
                )}
            >
                <span aria-hidden="true" className="mx-auto mb-3 h-1 w-10 shrink-0 rounded-(--radius-pill) bg-border" />
                <SheetTitle className="px-2 text-xl font-bold">{title}</SheetTitle>
                {description ? <SheetDescription className="mt-0.5 px-2">{description}</SheetDescription> : null}
                {children(closeThen)}
            </SheetContent>
        </Sheet>
    );
};

export default PhoneSheet;
