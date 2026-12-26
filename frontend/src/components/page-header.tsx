import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { usePhoneHeaderSlot } from "@/hooks/usePhoneHeaderSlot";
import { createPortal } from "react-dom";
import type { ReactNode } from "react";

type PageHeaderProps = {
    title: string;
    action?: ReactNode;
};

const PageHeader = ({ title, action }: PageHeaderProps) => {
    // Il titolo della pagina è già qui: da qui finisce anche nella barra delle schede,
    // senza che ogni pagina debba ripeterlo.
    useDocumentTitle(title);

    const phoneSlot = usePhoneHeaderSlot();

    // Sul telefono titolo e pulsanti stanno nell'intestazione dell'app: una riga in più per l'elenco.
    if (phoneSlot) {
        return createPortal(
            <>
                <h1 className="min-w-0 flex-1 truncate text-xl font-bold tracking-tight">{title}</h1>
                {action}
            </>,
            phoneSlot
        );
    }

    // Titolo e azione stanno sulla stessa riga anche su mobile, e vanno a capo solo se non ci
    // stanno. Prima sotto `sm` erano impilati (`flex-col`) per far posto ai tre pulsanti della
    // dashboard, ma in colonna ogni figlio si stira: il singolo "+" delle altre pagine
    // diventava una barra blu larga quanto lo schermo. Chi ha bisogno di una riga intera
    // (la dashboard) lo chiede dal proprio contenitore con `w-full sm:w-auto`.
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                {/* `min-w-0 flex-1`: il titolo prende lo spazio che avanza e, se serve, va a capo,
                    invece di spingere il pulsante su una seconda riga. */}
                <div className="flex min-w-0 flex-1 flex-col">
                    <h1 className="text-title">{title}</h1>
                </div>
                {action}
            </div>
        </div>
    );
};

export default PageHeader;
