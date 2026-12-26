import {
    PhoneDetailHeader,
    phonePanelClassName,
    PhoneQuickActions,
    type PhoneQuickAction,
} from "@/components/phone/phone-detail";
import type { RowAction } from "@/components/row-actions";
import { PhoneLink } from "@/components/table-cells";
import { formatCustomerName } from "@/lib/customers";
import { formatPersonName } from "@/lib/people";
import { formatPhoneHref } from "@/lib/phoneLink";
import { cn, formatDate } from "@/lib/utils";
import type { CustomerDto } from "@/types/dtos";
import { Mail, Phone, Plus } from "lucide-react";

type CustomerPhoneHeaderProps = {
    customer: CustomerDto;
    onBack: () => void;
    onCreateIntervention: () => void;
    /** Le voci del menu ⋮ in alto. */
    actions: RowAction[];
};

/** La cima della scheda cliente sul telefono: chi è e come si contatta, con chiama, email e nuovo intervento. */
const CustomerPhoneHeader = ({ customer, onBack, onCreateIntervention, actions }: CustomerPhoneHeaderProps) => {
    const isCompany = customer.kind === "company";
    // Il referente ha la sua riga sotto: nel titolo di un'azienda basta il suo nome.
    const name = customer.companyName ?? formatCustomerName(customer);
    const contact = isCompany ? formatPersonName(customer).trim() : "";
    const phones = [customer.phoneNumber, customer.phoneNumberSecondary].filter((value) => value != null);
    const quickActions: PhoneQuickAction[] = [
        ...(phones.length > 0 ? [{ label: "Chiama", icon: Phone, href: formatPhoneHref(phones[0]) }] : []),
        ...(customer.email ? [{ label: "Email", icon: Mail, href: `mailto:${customer.email}` }] : []),
        { label: "Intervento", icon: Plus, onClick: onCreateIntervention },
    ];

    return (
        <>
            <PhoneDetailHeader label={`Cliente #${customer.id}`} onBack={onBack} actions={actions} />
            <div className={cn(phonePanelClassName, "grid gap-3 py-3.5")}>
                <div>
                    <h1 className="text-xl leading-tight font-bold wrap-anywhere">{name}</h1>
                    <div className="mt-1 text-muted-foreground">
                        <p>{[isCompany ? "Azienda" : "Privato", customer.city].filter(Boolean).join(" · ")}</p>
                        {contact ? <p>Referente: {contact}</p> : null}
                        {phones.length > 0 ? (
                            <p className="flex flex-wrap gap-x-4">
                                {phones.map((phone) => (
                                    <PhoneLink key={phone} value={phone} />
                                ))}
                            </p>
                        ) : null}
                        {customer.email ? <p className="break-all">{customer.email}</p> : null}
                        {customer.createdAt ? (
                            <p className="text-sm">Cliente dal {formatDate(customer.createdAt)}</p>
                        ) : null}
                    </div>
                </div>
                <PhoneQuickActions actions={quickActions} />
            </div>
        </>
    );
};

export default CustomerPhoneHeader;
