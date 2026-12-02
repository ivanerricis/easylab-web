import OptionSelector, { type SelectorOption } from "@/components/option-selector";
import { interventionSettlementLabels, type InterventionSettlement } from "@/lib/interventions";
import { Ban, Banknote, CreditCard, ReceiptText } from "lucide-react";

type Props = {
    value: InterventionSettlement;
    onValueChange: (value: InterventionSettlement) => void;
    className?: string;
    orientation?: "horizontal" | "vertical" | "stacked";
};

const settlementOptions: SelectorOption<InterventionSettlement>[] = [
    { value: "non_paid", label: interventionSettlementLabels.non_paid, icon: Ban },
    { value: "cash", label: interventionSettlementLabels.cash, icon: Banknote },
    { value: "card", label: interventionSettlementLabels.card, icon: CreditCard },
    { value: "to_invoice", label: interventionSettlementLabels.to_invoice, icon: ReceiptText },
];

/**
 * Come si chiude un intervento: si incassa sul posto (contanti o carta) oppure si fattura, e chi
 * si fattura paga dopo. Prima erano due scelte separate, «Pagamento» e «Fatturazione», e si
 * potevano segnare insieme: per il laboratorio è una contraddizione, e le righe «da fatturare»
 * restavano rosse finché non si spuntava anche «Pagato».
 */
const SettlementSelector = ({ value, onValueChange, className, orientation = "horizontal" }: Props) => (
    <OptionSelector
        value={value}
        onValueChange={onValueChange}
        options={settlementOptions}
        ariaLabel="Chiusura"
        className={className}
        orientation={orientation}
    />
);

export default SettlementSelector;
