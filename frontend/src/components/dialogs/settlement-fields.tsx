import DatePickerField from "@/components/date-picker-field";
import EuroInput from "@/components/euro-input";
import FormField from "@/components/form-field";
import OptionSelector, { type SelectorOption } from "@/components/option-selector";
import SettlementStateSelector from "@/components/settlement-state-selector";
import { Input } from "@/components/ui/input";
import { fieldErrorAria, fieldProps } from "@/lib/formField";
import {
    invoiceNumberMaxLength,
    stateHasPayment,
    stateHasPrice,
    type InterventionState,
    type SettlementFieldErrors,
    type SettlementFormValues,
} from "@/lib/interventionStates";
import { getTodayDateString } from "@/lib/interventions";
import { cn } from "@/lib/utils";
import type { PaymentMethod } from "@/types/dtos";
import { Banknote, CreditCard, ReceiptText } from "lucide-react";

/**
 * I campi che dipendono dallo stato, comuni a interventi e report: stato, come si è pagato,
 * prezzo, numero e data della fattura. Prima stavano dentro `intervention-form-fields.tsx`; i
 * report hanno lo stesso modello (0064) e li usano così come sono.
 */
type SettlementFieldsProps = {
    values: SettlementFormValues;
    errors: SettlementFieldErrors;
    onChange: (patch: Partial<SettlementFormValues>) => void;
    /** L'etichetta del prezzo: "Prezzo" per gli interventi, "Prezzo interno" per i report. */
    priceLabel: string;
};

/** Il prezzo compare solo con contanti o carta (vedi `stateHasPrice`) ed è obbligatorio: lo stato lo decide il pannello. */
const SettlementPriceField = ({
    values,
    errors,
    onChange,
    priceLabel,
    required,
}: SettlementFieldsProps & { required: boolean }) => (
    <FormField labelSize="sm" id="price" label={priceLabel} className="gap-1" required={required} error={errors.price}>
        <EuroInput
            {...fieldProps("price", { error: errors.price })}
            value={values.price}
            onChange={(event) => onChange({ price: event.target.value })}
        />
    </FormField>
);

// In una riga sola (`segmented`), con l'icona accanto alla scritta: sopra, come in `stacked`, le
// voci erano alte il doppio.
const cashOption: SelectorOption<PaymentMethod> = { value: "cash", label: "Contanti", icon: Banknote };
const cardOption: SelectorOption<PaymentMethod> = { value: "card", label: "Carta", icon: CreditCard };

/** Un pagato è stato incassato: contanti o carta, e uno dei due va scelto. */
const paidWithOptions = [cashOption, cardOption];
/** Da fatturare e Fatturato possono anche non essere stati incassati: si paga con la fattura. */
const invoicePaymentOptions: SelectorOption<PaymentMethod>[] = [
    // "Fattura" e non "Con la fattura" come nel dettaglio e nel PDF: tre voci in una riga del
    // riquadro stretto, e la scritta lunga andava a capo.
    { value: "non_paid", label: "Fattura", icon: ReceiptText },
    cashOption,
    cardOption,
];

/**
 * Come si è pagato. Con Pagato "Con la fattura" non c'è: se il valore è ancora `non_paid` (si è
 * cambiato stato senza scegliere) nessuna voce è segnata e al salvataggio compare l'errore, invece
 * di partire con una risposta presunta.
 */
const SettlementPaymentField = ({ values, errors, onChange }: SettlementFieldsProps) => {
    const isPaid = values.state === "paid";

    return (
        <FormField
            labelSize="sm"
            id="paymentMethod"
            label={isPaid ? "Pagato con" : "Pagamento"}
            className="gap-1"
            required={isPaid}
            error={errors.paymentMethod}
        >
            <OptionSelector
                id="paymentMethod"
                value={isPaid && values.paymentMethod === "non_paid" ? null : values.paymentMethod}
                onValueChange={(paymentMethod) => onChange({ paymentMethod })}
                options={isPaid ? paidWithOptions : invoicePaymentOptions}
                ariaLabel={isPaid ? "Pagato con" : "Pagamento"}
                orientation="segmented"
                invalid={errors.paymentMethod != null}
                describedBy={errors.paymentMethod ? "paymentMethod-error" : undefined}
            />
        </FormField>
    );
};

/** Numero e data della fattura emessa: obbligatori con lo stato Fatturato. */
const SettlementInvoiceFields = ({ values, errors, onChange }: SettlementFieldsProps) => (
    // Affiancati: uno sotto l'altro allungavano il riquadro di una riga intera.
    <div className="grid grid-cols-2 items-start gap-3">
        <FormField
            labelSize="sm"
            id="invoiceNumber"
            label="Numero fattura"
            className="gap-1"
            required
            error={errors.invoiceNumber}
        >
            <Input
                {...fieldProps("invoiceNumber", { error: errors.invoiceNumber })}
                maxLength={invoiceNumberMaxLength}
                value={values.invoiceNumber}
                onChange={(event) => onChange({ invoiceNumber: event.target.value })}
            />
        </FormField>
        <FormField
            labelSize="sm"
            id="invoiceDate"
            label="Data fattura"
            className="gap-1"
            required
            error={errors.invoiceDate}
        >
            <DatePickerField
                id="invoiceDate"
                {...fieldErrorAria("invoiceDate", errors.invoiceDate)}
                value={values.invoiceDate}
                onValueChange={(invoiceDate) => onChange({ invoiceDate })}
            />
        </FormField>
    </div>
);

/**
 * Lo stato e, sotto, solo i campi che quello stato richiede: come si è pagato (Pagato, Da fatturare,
 * Fatturato), il prezzo (solo con contanti o carta) e numero e data della fattura (Fatturato).
 * Cambiando stato gli altri valori restano nel modulo, così un ripensamento non li fa perdere; al
 * salvataggio si manda solo ciò che lo stato prevede (vedi `toSettlementSubmitFields`).
 */
const SettlementStatePanel = ({
    states,
    className,
    priceMode = "payment",
    compact = false,
    ...props
}: SettlementFieldsProps & {
    states: InterventionState[];
    className?: string;
    /**
     * Quando compare il prezzo. "payment" (interventi): solo con contanti o carta, sempre obbligatorio.
     * "always" (report): in ogni stato tranne Non dovuto (prezzo 0), obbligatorio solo con contanti o
     * carta; negli altri casi è facoltativo e si tiene.
     */
    priceMode?: "payment" | "always";
    /** Stato a pillole (vedi `SettlementStateSelector`) e spazio riservato più basso, tarato su quelle. */
    compact?: boolean;
}) => {
    const { values, onChange } = props;
    const { state, paymentMethod } = values;
    const priceRequired = stateHasPrice(state, paymentMethod);
    const showPrice = priceMode === "always" ? state !== "not_due" : priceRequired;

    const handleStateChange = (nextState: InterventionState) => {
        // Una fattura emessa di solito è di oggi: si propone la data, che resta modificabile.
        onChange({
            state: nextState,
            ...(nextState === "invoiced" && values.invoiceDate === "" ? { invoiceDate: getTodayDateString() } : {}),
        });
    };

    return (
        // Sempre alto quanto il caso più alto (Fatturato con carta: stato, pagamento, prezzo, numero e
        // data): i campi qui sotto compaiono e spariscono con lo stato, e senza riservare lo spazio il
        // dialogo si allungava e si stringeva a ogni scelta. `content-start`: le righe restano in cima.
        <div
            className={cn(
                "grid content-start items-start gap-4",
                compact ? "min-h-[19.5rem]" : "min-h-[31rem]",
                className
            )}
        >
            <FormField labelSize="sm" id="state" label="Stato" className="gap-1">
                <SettlementStateSelector
                    id="state"
                    value={state}
                    onValueChange={handleStateChange}
                    states={states}
                    compact={compact}
                />
            </FormField>
            {stateHasPayment(state) ? <SettlementPaymentField {...props} /> : null}
            {showPrice ? <SettlementPriceField {...props} required={priceRequired} /> : null}
            {state === "invoiced" ? <SettlementInvoiceFields {...props} /> : null}
        </div>
    );
};

export default SettlementStatePanel;
