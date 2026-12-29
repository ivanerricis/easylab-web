import type { ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";

type MobileFiltersSheetProps = {
    /** Quanti filtri sono attivi (l'ordinamento non conta: non toglie righe): il numero sul pulsante. */
    activeCount: number;
    /**
     * Riporta filtri e ordinamento ai valori di serie. Senza, nel pannello non c'è «Azzera»: chi aveva
     * impostato tre filtri doveva disfarli uno a uno, ognuno dentro il suo menu.
     */
    onReset?: () => void;
    /**
     * Se c'è qualcosa da azzerare. Di serie lo dicono i filtri attivi; la lista che ha anche un
     * ordinamento da riportare al predefinito lo passa a mano, perché l'ordinamento non è nel conteggio.
     */
    canReset?: boolean;
    children: ReactNode;
};

/**
 * Su telefono i filtri di una lista non stanno in una barra: stato, tipo, ordinamento e le due
 * date occupavano da soli tre righe sopra l'elenco. Qui restano dietro un solo pulsante, che apre
 * un pannello dal basso; il numero sul pulsante dice se c'è qualcosa di attivo anche a pannello
 * chiuso, così una lista filtrata non sembra una lista vuota "senza motivo".
 *
 * I controlli sono i figli, gli stessi della barra desktop: il pannello non ne duplica la logica.
 */
const MobileFiltersSheet = ({
    activeCount,
    onReset,
    canReset = activeCount > 0,
    children,
}: MobileFiltersSheetProps) => {
    // Il numero sta nel nome del pulsante: prima il nome era "Filtri" e basta, e siccome
    // `aria-label` sostituisce il contenuto, il pallino (con il suo "1 attivi", anche sgrammaticato)
    // non arrivava mai allo screen reader.
    const triggerLabel =
        activeCount > 0 ? `Filtri, ${activeCount} ${activeCount === 1 ? "attivo" : "attivi"}` : "Filtri";

    return (
        <Sheet>
            <SheetTrigger asChild>
                <Button variant="outline" size="lg" className="h-10 gap-2 px-3" aria-label={triggerLabel}>
                    <SlidersHorizontal className="size-4" />
                    <span>Filtri</span>
                    {activeCount > 0 ? (
                        <span
                            aria-hidden="true"
                            className="flex size-5 items-center justify-center rounded-(--radius-pill) bg-primary text-xs font-semibold text-primary-foreground"
                        >
                            {activeCount}
                        </span>
                    ) : null}
                </Button>
            </SheetTrigger>
            <SheetContent side="bottom" className="max-h-[85dvh] rounded-t-xl pb-[env(safe-area-inset-bottom)]">
                <SheetHeader>
                    <SheetTitle className="text-section">Filtri</SheetTitle>
                    <SheetDescription className="sr-only">Filtra e ordina l&apos;elenco.</SheetDescription>
                </SheetHeader>
                <div className="scroll-hint-y flex flex-col gap-4 overflow-y-auto px-4 [--scroll-hint-gap:--spacing(4)] *:[--scroll-hint-gap:0px]">
                    {children}
                </div>
                <SheetFooter>
                    {onReset ? (
                        // Non chiude il pannello: dopo l'azzeramento si vede subito com'è tornata la lista
                        // e si può ripartire con altri filtri.
                        <Button variant="outline" size="lg" className="h-10" disabled={!canReset} onClick={onReset}>
                            Azzera
                        </Button>
                    ) : null}
                    <SheetClose asChild>
                        <Button size="lg" className="h-10">
                            Mostra risultati
                        </Button>
                    </SheetClose>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
};

/** Un controllo del pannello con la sua etichetta sopra: nel pannello non c'è più l'icona a dire di che filtro si tratta. */
export const MobileFilterField = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="grid gap-1.5">
        <span className="text-sm font-medium">{label}</span>
        {children}
    </div>
);

export default MobileFiltersSheet;
