import OptionSelector, { type SelectorOption } from "@/components/option-selector";
import { FileCheck2, X } from "lucide-react";

type Props = {
    value: boolean;
    onValueChange: (value: boolean) => void;
    /** Spento finché l'intervento non è "Da fatturare": una fattura emessa presuppone che vada emessa. */
    disabled?: boolean;
    className?: string;
    /** `id`, `invalid` e `describedBy` come in `OptionSelector`: servono al focus e all'errore del campo. */
    id?: string;
    invalid?: boolean;
    describedBy?: string;
    orientation?: "horizontal" | "vertical" | "stacked";
};

/** Prima il "no", come `ToInvoiceSelector`: `invoiced` nasce a `false`. */
const invoicedOptions: SelectorOption<boolean>[] = [
    {
        value: false,
        label: "Non fatturato",
        icon: X,
    },
    {
        value: true,
        label: "Fatturato",
        icon: FileCheck2,
    },
];

/** Dice se la fattura è già stata emessa; segue `ToInvoiceSelector`, che dice se va emessa. */
const InvoicedSelector = ({
    value,
    onValueChange,
    disabled,
    className,
    id,
    invalid,
    describedBy,
    orientation = "horizontal",
}: Props) => (
    <OptionSelector
        value={value}
        onValueChange={onValueChange}
        options={invoicedOptions}
        ariaLabel="Fatturato"
        className={className}
        orientation={orientation}
        disabled={disabled}
        id={id}
        invalid={invalid}
        describedBy={describedBy}
    />
);

export default InvoicedSelector;
