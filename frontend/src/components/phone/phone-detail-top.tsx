import {
    PhoneDetailHeader,
    phonePanelClassName,
    PhoneQuickActions,
    type PhoneQuickAction,
} from "@/components/phone/phone-detail";
import type { RowAction } from "@/components/row-actions";
import { useDetailDelete, type DetailDeleteOptions } from "@/hooks/useDetailDelete";
import { cn } from "@/lib/utils";
import { Pencil, RefreshCw, Trash2 } from "lucide-react";
import type { ReactNode } from "react";

type PhoneDetailTopProps = {
    /** La scritta breve accanto alla freccia: «Contratto #12». */
    label: string;
    onBack: () => void;
    name: ReactNode;
    /** Lo stato, accanto al nome. */
    badge?: ReactNode;
    /** Una riga di testo per voce; quelle vuote non compaiono. */
    lines: ReactNode[];
    quickActions: PhoneQuickAction[];
    onRefresh: () => Promise<void>;
    onEdit: () => void;
    deleteOptions: DetailDeleteOptions;
};

/**
 * La cima delle schede di contratto, collaboratore, tecnico e fornitore sul telefono, come in quelle di
 * cliente e intervento: chi è, le azioni più usate col nome scritto, le altre dietro i tre puntini. Prima
 * c'era una fila di quattro icone, «Elimina» compresa, e i dati in righe alte.
 */
const PhoneDetailTop = ({
    label,
    onBack,
    name,
    badge,
    lines,
    quickActions,
    onRefresh,
    onEdit,
    deleteOptions,
}: PhoneDetailTopProps) => {
    const deletion = useDetailDelete(deleteOptions);
    const actions: RowAction[] = [
        { key: "edit", label: "Modifica", ariaLabel: "Modifica", icon: Pencil, onSelect: onEdit },
        { key: "refresh", label: "Aggiorna", ariaLabel: "Aggiorna", icon: RefreshCw, onSelect: () => void onRefresh() },
        {
            key: "delete",
            label: "Elimina",
            ariaLabel: deleteOptions.title,
            icon: Trash2,
            variant: "destructive",
            onSelect: deletion.open,
        },
    ];

    return (
        <>
            <PhoneDetailHeader label={label} onBack={onBack} actions={actions} />
            <div className={cn(phonePanelClassName, "grid gap-3 py-3.5")}>
                <div>
                    <div className="flex items-start justify-between gap-3">
                        <h1 className="text-xl leading-tight font-bold wrap-anywhere">{name}</h1>
                        {badge}
                    </div>
                    <div className="mt-1 text-muted-foreground">
                        {lines.map((line, index) => (line ? <div key={index}>{line}</div> : null))}
                    </div>
                </div>
                {quickActions.length > 0 ? <PhoneQuickActions actions={quickActions} /> : null}
            </div>
            {deletion.dialog}
        </>
    );
};

export default PhoneDetailTop;
