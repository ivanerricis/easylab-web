/* eslint-disable react-refresh/only-export-components -- il componente e le funzioni sul testo della motivazione stanno insieme */
import { Fragment, type ReactNode } from "react";
import { Link } from "react-router-dom";

/** `#1471`: il numero di un intervento scritto nella motivazione di un movimento di cassa. */
const interventionRefPattern = /#(\d+)/g;

/**
 * I numeri degli interventi citati con `#numero`, senza doppioni e nell'ordine in cui compaiono. Un numero
 * oltre i limiti di un intero sicuro è scartato: il server lo rifiuterebbe come intervento inesistente,
 * ma qui non vale la pena nemmeno chiederglielo.
 */
export const extractInterventionRefs = (reason: string): number[] => {
    const ids: number[] = [];

    for (const match of reason.matchAll(interventionRefPattern)) {
        const id = Number(match[1]);

        if (Number.isSafeInteger(id) && id > 0 && !ids.includes(id)) {
            ids.push(id);
        }
    }

    return ids;
};

/**
 * La motivazione con ogni `#numero` trasformato in un link all'intervento. Il testo resta testo (React
 * lo protegge da solo), solo i numeri diventano `Link`: in tabella e nell'anteprima del dialogo la
 * motivazione si legge uguale e si può cliccare per aprire l'intervento citato.
 */
export const CashReasonText = ({ reason, linkClassName }: { reason: string; linkClassName?: string }) => {
    const parts: ReactNode[] = [];
    let lastIndex = 0;

    for (const match of reason.matchAll(interventionRefPattern)) {
        const start = match.index ?? 0;

        if (start > lastIndex) {
            parts.push(reason.slice(lastIndex, start));
        }

        parts.push(
            <Link
                to={`/interventions/${match[1]}`}
                className={linkClassName ?? "text-primary underline-offset-4 hover:underline"}
                title={`Apre l'intervento #${match[1]}`}
                // Dentro una riga o una scheda cliccabile il clic sul link non deve aprire anche quella.
                onClick={(event) => event.stopPropagation()}
            >
                #{match[1]}
            </Link>
        );
        lastIndex = start + match[0].length;
    }

    if (lastIndex < reason.length) {
        parts.push(reason.slice(lastIndex));
    }

    return (
        <>
            {parts.map((part, index) => (
                <Fragment key={index}>{part}</Fragment>
            ))}
        </>
    );
};

/** Il testo ha almeno un `#numero`? Serve a mostrare l'anteprima dei link solo quando ce n'è uno. */
export const hasInterventionRefs = (reason: string) => extractInterventionRefs(reason).length > 0;
