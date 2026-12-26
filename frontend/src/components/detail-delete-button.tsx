import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useDetailDelete, type DetailDeleteOptions } from "@/hooks/useDetailDelete";
import { Trash2 } from "lucide-react";

type Props = DetailDeleteOptions & {
    /** Etichetta accessibile e testo del suggerimento, es. "Elimina report". */
    label: string;
};

/**
 * "Elimina" nell'intestazione di una scheda (report, intervento, cliente). Prima si poteva
 * eliminare solo dalle righe degli elenchi: dalla scheda bisognava tornare indietro e ritrovare
 * la riga. Chiede la stessa conferma degli elenchi (digitare ELIMINA) e poi torna indietro,
 * come la freccia dell'intestazione (`useGoBack`).
 *
 * Prima andava a `redirectTo` sostituendo la voce della cronologia: si tornava sì all'elenco, ma
 * a uno nuovo, senza la ricerca, i filtri e la pagina da cui si era aperta la scheda (stanno
 * nell'indirizzo dell'elenco: vedi `useListUrlState`), e chi era arrivato da un'altra scheda
 * (il report aperto dal cliente) finiva su un elenco che non aveva mai visto. Tornando indietro
 * nella cronologia l'elenco riappare com'era, e la riga eliminata non c'è più perché si ricarica
 * al montaggio. La scheda eliminata resta solo "avanti", dove al massimo mostra "non trovato".
 */
const DetailDeleteButton = ({ label, ...options }: Props) => {
    const deletion = useDetailDelete(options);

    return (
        <>
            <Tooltip>
                <TooltipTrigger asChild>
                    <Button variant="destructive" size="lg" onClick={deletion.open} aria-label={label}>
                        <Trash2 className="size-5" />
                        {/* 14px come le altre azioni dell'intestazione (`DetailHeaderAction`), non più 18px. */}
                        <span className="hidden lg:inline">Elimina</span>
                    </Button>
                </TooltipTrigger>
                <TooltipContent>{label}</TooltipContent>
            </Tooltip>

            {deletion.dialog}
        </>
    );
};

export default DetailDeleteButton;
