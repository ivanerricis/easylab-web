import CustomerLink from "@/components/customer-link";
import DetailItem, { DetailGrid } from "@/components/detail-item";
import {
    PhoneActionBar,
    PhoneDetailHeader,
    phonePanelClassName,
    PhoneQuickActions,
    PhoneSection,
    type PhoneQuickAction,
} from "@/components/phone/phone-detail";
import type { RowAction } from "@/components/row-actions";
import StatusBadge from "@/components/status-badge";
import { PhoneLink } from "@/components/table-cells";
import { Button } from "@/components/ui/button";
import type { getIntervention } from "@/lib/api";
import { formatDeviceLine } from "@/lib/customerDevices";
import { formatDayLabel } from "@/lib/dayLabel";
import {
    formatInterventionCardStatus,
    getInterventionRowColor,
    interventionDescriptionLabel,
    isAssistanceInterventionType,
} from "@/lib/interventions";
import {
    formatInterventionPayment,
    formatInvoiceLine,
    interventionStateOf,
    stateHasPrice,
} from "@/lib/interventionStates";
import { formatInterventionHours, formatInterventionTypeShort } from "@/lib/phoneCards";
import { formatPhoneHref } from "@/lib/phoneLink";
import { cn, formatDateTime, formatEuro, formatYesNo } from "@/lib/utils";
import { Check, Mail, Pencil, Phone, Printer, RefreshCw } from "lucide-react";
import InterventionContractItem from "./intervention-contract-item";

type InterventionPhoneViewProps = {
    intervention: Awaited<ReturnType<typeof getIntervention>>;
    isReloading: boolean;
    onBack: () => void;
    onEdit: () => void;
    onPrint: () => void;
    onEmail: () => void;
    onChangeStatus: () => void;
    /** Le voci del menu ⋮ in alto. */
    actions: RowAction[];
};

const longTextClassName = "text-base wrap-anywhere whitespace-pre-line";

/**
 * La scheda dell'intervento sul telefono: in cima chi, quando e in che stato, con chiama, email e stampa; poi cosa
 * c'era da fare e cosa si è fatto; in fondo, sempre a portata di pollice, modifica e chiusura. Le voci vuote
 * non compaiono, tranne l'assistenza effettuata, che è la cosa da scrivere.
 */
const InterventionPhoneView = ({
    intervention,
    isReloading,
    onBack,
    onEdit,
    onPrint,
    onEmail,
    onChangeStatus,
    actions,
}: InterventionPhoneViewProps) => {
    const isLab = intervention.type === "lab";
    const state = interventionStateOf(intervention);
    const payment = formatInterventionPayment(state, intervention.paymentMethod);
    const customerName = intervention.customerName ?? "Cliente sconosciuto";
    const showsProblem = isAssistanceInterventionType(intervention.type) && (!isLab || intervention.problem);
    const quickActions: PhoneQuickAction[] = [
        ...(intervention.customerPhone
            ? [{ label: "Chiama", icon: Phone, href: formatPhoneHref(intervention.customerPhone) }]
            : []),
        { label: "Email", icon: Mail, onClick: onEmail },
        { label: "Stampa", icon: Printer, onClick: onPrint },
    ];

    return (
        <div
            aria-busy={isReloading}
            className={cn("flex w-full flex-col gap-4 self-start", isReloading && "opacity-60 transition-opacity")}
        >
            <PhoneDetailHeader label={`#${intervention.id}`} onBack={onBack} actions={actions} />

            <div className={cn(phonePanelClassName, "grid gap-3 py-3.5")}>
                <div>
                    <div className="flex items-start justify-between gap-3">
                        <h1 className="text-xl leading-tight font-bold wrap-anywhere">
                            <span className="sr-only">Intervento #{intervention.id} - </span>
                            <CustomerLink customerId={intervention.customerId} name={customerName} />
                        </h1>
                        <StatusBadge color={getInterventionRowColor(intervention)} className="mt-0.5">
                            <span className="sr-only">Stato: </span>
                            {formatInterventionCardStatus(intervention)}
                        </StatusBadge>
                    </div>
                    <p className="mt-1 text-muted-foreground">
                        {[
                            formatDayLabel(intervention.interventionDate),
                            formatInterventionHours(intervention),
                            formatInterventionTypeShort(intervention.type),
                        ]
                            .filter(Boolean)
                            .join(" · ")}
                    </p>
                </div>
                <PhoneQuickActions actions={quickActions} />
            </div>

            {isLab ? (
                <PhoneSection title="Dispositivo">
                    <DetailGrid layout="rows">
                        <DetailItem label="Dispositivo" value={intervention.device ?? "-"} />
                        <DetailItem label="Difetto" value={intervention.issue ?? "-"} />
                        <DetailItem label="Password" value={intervention.password ?? "-"} />
                        <DetailItem label="Alimentatore" value={formatYesNo(intervention.charger)} />
                        <DetailItem label="Backup dati" value={formatYesNo(intervention.dataBackup)} />
                        <DetailItem label="Avvisato" value={formatYesNo(intervention.alerted)} />
                        <DetailItem label="Ritirato" value={formatYesNo(intervention.pickedUp)} />
                    </DetailGrid>
                </PhoneSection>
            ) : null}

            {showsProblem ? (
                <PhoneSection title="Problema">
                    <p className={longTextClassName}>{intervention.problem ?? "-"}</p>
                </PhoneSection>
            ) : null}

            <PhoneSection title={interventionDescriptionLabel(intervention.type)}>
                {intervention.description ? (
                    <p className={longTextClassName}>{intervention.description}</p>
                ) : (
                    <p className="text-base text-muted-foreground">Ancora da compilare</p>
                )}
            </PhoneSection>

            {intervention.note ? (
                <PhoneSection title="Note">
                    <p className={longTextClassName}>{intervention.note}</p>
                </PhoneSection>
            ) : null}

            <PhoneSection title="Informazioni">
                <DetailGrid layout="rows">
                    <DetailItem label="Collaboratore" value={intervention.collaboratorName ?? "-"} />
                    <DetailItem label="Telefono" value={<PhoneLink value={intervention.customerPhone} />} />
                    {intervention.contractId != null ? (
                        <InterventionContractItem contractId={intervention.contractId} />
                    ) : null}
                    {intervention.customerDevice ? (
                        <DetailItem label="Dispositivo" value={formatDeviceLine(intervention.customerDevice)} />
                    ) : null}
                    {payment ? <DetailItem label="Pagamento" value={payment} /> : null}
                    {isLab || stateHasPrice(state, intervention.paymentMethod) ? (
                        <DetailItem
                            label="Prezzo"
                            value={intervention.price != null ? formatEuro(intervention.price) : "-"}
                        />
                    ) : null}
                    {intervention.technicianId != null ? (
                        <>
                            <DetailItem
                                label="Tecnico esterno"
                                value={intervention.technicianName ?? `Tecnico #${intervention.technicianId}`}
                            />
                            <DetailItem
                                label="Prezzo lavoro tecnico"
                                value={formatEuro(intervention.technicianPrice ?? 0)}
                            />
                            <DetailItem
                                label="Totale"
                                value={formatEuro((intervention.price ?? 0) + (intervention.technicianPrice ?? 0))}
                            />
                        </>
                    ) : null}
                    {state === "invoiced" && intervention.invoiceNumber && intervention.invoiceDate ? (
                        <DetailItem
                            label="Fattura"
                            value={formatInvoiceLine(intervention.invoiceNumber, intervention.invoiceDate)}
                        />
                    ) : null}
                    <DetailItem label="Creato il" value={formatDateTime(intervention.created_at)} />
                    {intervention.updated_at ? (
                        <DetailItem label="Ultimo aggiornamento" value={formatDateTime(intervention.updated_at)} />
                    ) : null}
                </DetailGrid>
            </PhoneSection>

            <PhoneActionBar>
                <Button variant="outline" className="flex-1 bg-card" onClick={onEdit}>
                    <Pencil className="size-5" />
                    Modifica
                </Button>
                <Button className="flex-[1.6]" aria-haspopup="dialog" onClick={onChangeStatus}>
                    {state === "open" ? <Check className="size-5" /> : <RefreshCw className="size-5" />}
                    {state === "open" ? "Chiudi intervento" : "Cambia stato"}
                </Button>
            </PhoneActionBar>
        </div>
    );
};

export default InterventionPhoneView;
