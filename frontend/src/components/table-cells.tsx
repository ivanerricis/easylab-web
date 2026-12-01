/* eslint-disable react-refresh/only-export-components -- i pezzi delle celle e le loro costanti stanno insieme, come `ui/*` */
import type { ReactNode } from "react";
import { paymentMethodLabels } from "@/lib/reports";
import { formatDate, formatEuro } from "@/lib/utils";
import type { PaymentMethod } from "@/types/dtos";

/**
 * I pezzi con cui le colonne scrivono i valori nelle tabelle. Le tabelle sono più leggere perché
 * quello che conta si legge subito e il resto sta in secondo piano: il vuoto e l'ora accanto alla
 * data usano `cell-quiet` (index.css), un testo appena attenuato che
 * segue il colore della riga: un grigio fisso non si leggerebbe sulle righe piene.
 */

/** Il segnaposto che le colonne scrivono per un valore assente: in tabella diventa «—» (`renderCellValue`). */
export const emptyValuePlaceholder = "-";

export const EmptyValue = () => <span className="cell-quiet">—</span>;

/**
 * Il valore di una cella: il segnaposto «-» diventa «—» attenuato. Le colonne continuano a
 * scrivere "-" (i titoli delle schede su mobile lo riconoscono e lo saltano), e a trasformarlo è
 * la tabella.
 */
export const renderCellValue = (value: ReactNode): ReactNode =>
    value === emptyValuePlaceholder ? <EmptyValue /> : value;

/** Prezzi e importi: a destra, cifre di larghezza uguale. Lo zero non si attenua: è un dato. */
/**
 * Il telefono nelle schede su mobile: un link `tel:` che si tocca per chiamare. Solo nelle schede
 * (`cardRender`): in tabella, su desktop, il numero si seleziona e si copia, e un link lo intralcia.
 */
export const PhoneLink = ({ value }: { value: string | null | undefined }) =>
    value ? (
        <a href={`tel:${value.replace(/[^\d+]/g, "")}`} className="underline underline-offset-4">
            {value}
        </a>
    ) : (
        emptyValuePlaceholder
    );

export const moneyColumnClassName = "text-right tabular-nums";

export const MoneyValue = ({ value }: { value: number | null | undefined }) => (
    <span className="tabular-nums">{formatEuro(value)}</span>
);

/** Sì/No restano parole, tutte e due a piena intensità: il «No» è un dato, non un vuoto. Niente spunte. */
export const YesNoValue = ({ value }: { value: boolean }) => <>{value ? "Sì" : "No"}</>;

/** Il metodo di pagamento come piccola etichetta; «No» (non pagato) resta una parola, a piena intensità. */
export const PaymentMethodLabel = ({ method }: { method: PaymentMethod }) =>
    method === "non_paid" ? (
        <>No</>
    ) : (
        <span className="inline-flex items-center rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground">
            {paymentMethodLabels[method]}
        </span>
    );

const timeFormatter = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });

/** La data e, dopo, l'ora attenuata: «28/09/2026 10:30». Un valore assente o illeggibile dà «—». */
export const DateTimeValue = ({ value }: { value: string | Date | null | undefined }) => {
    const date = value instanceof Date ? value : value ? new Date(value) : null;

    if (!date || Number.isNaN(date.getTime())) {
        return <EmptyValue />;
    }

    return (
        <>
            {formatDate(date)} <span className="cell-quiet">{timeFormatter.format(date)}</span>
        </>
    );
};
