import DatePickerField from "@/components/date-picker-field";
import EuroInput from "@/components/euro-input";
import FormField from "@/components/form-field";
import FormSection, { tintedSectionClassName } from "@/components/dialogs/form-section";
import PaidStatusSelector from "@/components/paid-status-selector";
import InvoicedSelector from "@/components/invoiced-selector";
import ToInvoiceSelector from "@/components/to-invoice-selector";
import TimeField from "@/components/time-field";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { fieldErrorAria, fieldProps } from "@/lib/formField";
import { type InterventionFieldErrors, type InterventionFormState } from "@/lib/interventionForm";
import {
    interventionDateLabel,
    interventionDescriptionLabel,
    interventionStatusOptions,
    interventionTypeOptions,
    isAssistanceInterventionType,
    isCompletedInterventionStatus,
} from "@/lib/interventions";
import { formatContractOption } from "@/lib/contracts";
import { formatDeviceLine } from "@/lib/customerDevices";
import { formatPersonName } from "@/lib/people";
import { cn } from "@/lib/utils";
import type { CollaboratorDto, ContractDto, InterventionStatus, InterventionType, LinkedDeviceDto } from "@/types/dtos";
import type { ReactNode } from "react";

/**
 * I campi dell'intervento, uguali nei dialoghi di creazione e di modifica: prima ciascuno aveva
 * la sua copia di circa 230 righe, e ogni modifica andava fatta due volte (vedi
 * `InterventionFormState`). `onChange` riceve i campi cambiati; il dialogo li applica e toglie
 * l'errore dai campi toccati.
 */
type FieldsProps = {
    values: InterventionFormState;
    errors: InterventionFieldErrors;
    onChange: (patch: Partial<InterventionFormState>) => void;
};

/** Il collaboratore: sta nella sezione "Anagrafica", accanto al cliente, che i due dialoghi mostrano in modo diverso. */
export const InterventionCollaboratorField = ({
    values,
    errors,
    onChange,
    collaborators,
}: FieldsProps & { collaborators: CollaboratorDto[] }) => (
    <FormField
        labelSize="sm"
        id="collaboratorId"
        label="Collaboratore"
        className="gap-1"
        required
        error={errors.collaboratorId}
    >
        <Select value={values.collaboratorId} onValueChange={(collaboratorId) => onChange({ collaboratorId })}>
            <SelectTrigger
                id="collaboratorId"
                {...fieldErrorAria("collaboratorId", errors.collaboratorId)}
                className="w-full"
            >
                <SelectValue placeholder="Seleziona collaboratore" />
            </SelectTrigger>
            <SelectContent>
                {collaborators.map((collaborator) => (
                    <SelectItem key={collaborator.id} value={String(collaborator.id)}>
                        {formatPersonName(collaborator)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    </FormField>
);

/** Il valore del menu per "nessun contratto": Radix non ammette una voce con valore vuoto. */
const noContractValue = "none";

/** Il tipo: decide quali altri campi compaiono (orari e problema solo per l'assistenza) e come si chiamano. */
const InterventionTypeField = ({ values, onChange }: Pick<FieldsProps, "values" | "onChange">) => (
    <FormField labelSize="sm" id="type" label="Tipo intervento" className="gap-1">
        <Select value={values.type} onValueChange={(type) => onChange({ type: type as InterventionType })}>
            <SelectTrigger id="type" className="w-full">
                <SelectValue placeholder="Seleziona tipo" />
            </SelectTrigger>
            <SelectContent>
                {interventionTypeOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    </FormField>
);

const InterventionStatusField = ({ values, onChange }: Pick<FieldsProps, "values" | "onChange">) => (
    <FormField labelSize="sm" id="status" label="Stato" className="gap-1">
        <Select value={values.status} onValueChange={(status) => onChange({ status: status as InterventionStatus })}>
            <SelectTrigger id="status" className="w-full">
                <SelectValue placeholder="Seleziona stato" />
            </SelectTrigger>
            <SelectContent>
                {interventionStatusOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    </FormField>
);

const InterventionDateField = ({ values, errors, onChange }: FieldsProps) => (
    <FormField
        labelSize="sm"
        id="interventionDate"
        label={interventionDateLabel(values.type)}
        className="gap-1"
        required
        error={errors.interventionDate}
    >
        <DatePickerField
            id="interventionDate"
            {...fieldErrorAria("interventionDate", errors.interventionDate)}
            value={values.interventionDate}
            onValueChange={(interventionDate) => onChange({ interventionDate })}
        />
    </FormField>
);

/**
 * Orari e assistenza effettuata si chiedono solo a intervento completato: prima restano compilabili
 * ma senza asterisco, che segue `values.status` anche quando lo Stato sta in un altro riquadro (o
 * in un altro passo). L'asterisco rosso è l'unico segno dell'obbligo: le scritte "(facoltativo)"
 * accanto agli altri campi sono state tolte perché affollavano il form, e dicevano la stessa cosa
 * della sua assenza.
 */
const InterventionTimeFields = ({ values, errors, onChange }: FieldsProps) => (
    // Occupano tutta la riga della griglia, come le altre coppie: stretti in mezza colonna le
    // etichette andavano a capo ("Ora / inizio") e i campi non erano allineati con quelli sopra.
    <div className="grid grid-cols-2 items-start gap-4 lg:col-span-2">
        {(
            [
                ["startTime", "Ora inizio"],
                ["endTime", "Ora fine"],
            ] as const
        ).map(([field, label]) => (
            <FormField
                labelSize="sm"
                key={field}
                id={field}
                label={label}
                className="gap-1"
                required={isCompletedInterventionStatus(values.status)}
                error={errors[field]}
            >
                <TimeField
                    id={field}
                    {...fieldErrorAria(field, errors[field])}
                    value={values[field]}
                    // La fine propone orari dopo l'inizio, con la durata accanto.
                    after={field === "endTime" && values.startTime ? values.startTime : undefined}
                    onValueChange={(time) => onChange({ [field]: time })}
                />
            </FormField>
        ))}
    </div>
);

/**
 * I campi di testo affiancati (problema e assistenza effettuata; materiali e note) hanno la stessa
 * altezza, quella del più alto. Un `Textarea` si dimensiona sul contenuto (`field-sizing-content`),
 * placeholder compreso: quello delle note è lungo e andava a capo, e il campo accanto restava
 * più basso. Il campo si stende sull'altezza della riga (`self-stretch`) e la sua riga di
 * controllo prende lo spazio che resta (`grid-rows-[auto_1fr]`), dove il `Textarea` si allarga
 * da solo perché non ha un'altezza sua.
 */
const stretchedTextFieldClassName = "gap-1 self-stretch grid-rows-[auto_1fr]";

const InterventionProblemField = ({ values, errors, onChange }: FieldsProps) => (
    <FormField
        labelSize="sm"
        id="problem"
        label="Problema"
        className={stretchedTextFieldClassName}
        required
        error={errors.problem}
    >
        <Textarea
            {...fieldProps("problem", { error: errors.problem })}
            className="resize-none"
            rows={4}
            placeholder="Descrivi il problema riscontrato"
            value={values.problem}
            onChange={(event) => onChange({ problem: event.target.value })}
        />
    </FormField>
);

const InterventionDescriptionField = ({ values, errors, onChange }: FieldsProps) => (
    <FormField
        labelSize="sm"
        id="description"
        label={interventionDescriptionLabel(values.type)}
        className={stretchedTextFieldClassName}
        required={isCompletedInterventionStatus(values.status)}
        error={errors.description}
    >
        <Textarea
            {...fieldProps("description", { error: errors.description })}
            className="resize-none"
            rows={4}
            placeholder={
                values.type === "material_delivery"
                    ? "Elenca i materiali da consegnare"
                    : "Descrivi l'assistenza effettuata"
            }
            value={values.description}
            onChange={(event) => onChange({ description: event.target.value })}
        />
    </FormField>
);

const InterventionNoteField = ({
    values,
    onChange,
    className,
}: Pick<FieldsProps, "values" | "onChange"> & { className?: string }) => (
    <FormField labelSize="sm" id="note" label="Note" className={cn(stretchedTextFieldClassName, className)}>
        <Textarea
            id="note"
            className="resize-none"
            rows={4}
            placeholder="Annotazioni libere: accordi col cliente, promemoria, materiale da riportare"
            value={values.note}
            onChange={(event) => onChange({ note: event.target.value })}
        />
    </FormField>
);

const InterventionPriceField = ({ values, errors, onChange }: FieldsProps) => (
    <FormField labelSize="sm" id="price" label="Prezzo" className="gap-1" error={errors.price}>
        <EuroInput
            {...fieldProps("price", { error: errors.price })}
            value={values.price}
            onChange={(event) => onChange({ price: event.target.value })}
        />
    </FormField>
);

/**
 * Pagamento e fatturazione sono gruppi di radio, senza un controllo unico a cui legare
 * l'etichetta (si chiamano da sé con `ariaLabel`): la scritta è solo visiva, nella stessa misura
 * delle etichette dei campi accanto.
 */
const InterventionChoiceField = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="grid gap-1">
        <Label className="text-sm">{label}</Label>
        {children}
    </div>
);

const InterventionPaidField = ({ values, onChange }: Pick<FieldsProps, "values" | "onChange">) => (
    <InterventionChoiceField label="Pagamento">
        <PaidStatusSelector value={values.paid} onValueChange={(paid) => onChange({ paid })} orientation="stacked" />
    </InterventionChoiceField>
);

const InterventionInvoiceField = ({ values, onChange }: Pick<FieldsProps, "values" | "onChange">) => (
    <InterventionChoiceField label="Fatturazione">
        <ToInvoiceSelector
            value={values.toInvoice}
            onValueChange={(toInvoice) => onChange({ toInvoice })}
            orientation="stacked"
        />
    </InterventionChoiceField>
);

/**
 * Spento finché l'intervento non è da fatturare, ma solo se non è già segnato: se "Fatturato" è
 * vero deve restare attivo, altrimenti non si potrebbe toglierlo (togliere "Da fatturare" non lo
 * azzera: il modulo lo segnala e il server lo rifiuta).
 */
const InterventionInvoicedField = ({ values, errors, onChange }: FieldsProps) => {
    const error = values.invoiced && !values.toInvoice ? errors.invoiced : undefined;

    return (
        <InterventionChoiceField label="Fattura emessa">
            <InvoicedSelector
                id="invoiced"
                value={values.invoiced}
                onValueChange={(invoiced) => onChange({ invoiced })}
                disabled={!values.toInvoice && !values.invoiced}
                invalid={error != null}
                describedBy={error ? "invoiced-error" : undefined}
                orientation="stacked"
            />
            {error ? (
                <p id="invoiced-error" role="alert" className="text-sm text-destructive">
                    {error}
                </p>
            ) : null}
        </InterventionChoiceField>
    );
};

/**
 * Il riquadro tinto con l'avanzamento della pratica, a destra da `lg` in su: stato, prezzo,
 * pagamento e fatturazione, le parti che si toccano a ogni chiusura e che a 1280×720 restavano
 * sotto la piega. Lo stato decide gli obblighi di orari e assistenza effettuata, che stanno
 * nell'altra colonna.
 */
export const InterventionProgressSection = (props: FieldsProps) => (
    <FormSection title="Stato e pagamento" className={tintedSectionClassName}>
        <div className="grid items-start gap-4">
            <InterventionStatusField {...props} />
            <InterventionPriceField {...props} />
            <InterventionPaidField {...props} />
            <InterventionInvoiceField {...props} />
            <InterventionInvoicedField {...props} />
        </div>
    </FormSection>
);

/**
 * La sezione "Intervento". Con `withoutProgress` toglie stato, prezzo, pagamento e fatturazione,
 * che da `lg` stanno nel riquadro `InterventionProgressSection` accanto. Senza è la sezione
 * intera, come nella modifica e nel secondo passo della creazione su telefono.
 */
export const InterventionDetailsSection = ({
    values,
    errors,
    onChange,
    withoutProgress = false,
    contractOptions,
    contractHint,
    deviceChoices = [],
}: FieldsProps & {
    withoutProgress?: boolean;
    /**
     * I contratti di assistenza collegabili (vedi `useLinkableContracts`). Senza, o se è vuoto, il
     * campo non c'è; c'è solo per i tipi che consumano ore, cioè non per la consegna di materiale.
     */
    contractOptions?: ContractDto[];
    /** Perché il menu dei contratti manca pur avendo il cliente dei contratti (vedi `explainNoLinkableContract`). */
    contractHint?: string | null;
    /**
     * I dispositivi del contratto scelto (vedi `useInterventionDeviceChoice`). Il campo "Dispositivo"
     * c'è solo se il contratto ne ha almeno uno: senza contratto, o con un contratto senza dispositivi,
     * non compare.
     */
    deviceChoices?: LinkedDeviceDto[];
}) => {
    const common = { values, errors, onChange };
    const isAssistance = isAssistanceInterventionType(values.type);

    return (
        <FormSection title="Intervento">
            {/*
                `items-start` in tutte le griglie di campi: quando un campo mostra l'errore sotto di
                sé la riga si allunga, e senza le celle vicine si stiravano con lei spingendo in giù
                etichetta e campo.
            */}
            <div className="grid items-start gap-4 lg:grid-cols-2">
                <InterventionTypeField {...common} />
                {withoutProgress ? null : <InterventionStatusField {...common} />}
                <InterventionDateField {...common} />

                {/* Solo se c'è qualcosa da scegliere: un menu spento "Nessun contratto disponibile"
                    su ogni intervento di un cliente senza contratti era solo rumore. */}
                {contractHint && isAssistance ? (
                    <p role="status" className="text-sm text-muted-foreground lg:col-span-2">
                        {contractHint}
                    </p>
                ) : null}

                {contractOptions && contractOptions.length > 0 && isAssistance ? (
                    <FormField
                        labelSize="sm"
                        id="contractId"
                        label="Contratto di assistenza"
                        className="gap-1 lg:col-span-2"
                    >
                        <Select
                            value={values.contractId || noContractValue}
                            // Un valore vuoto non è una scelta: Radix lo emette quando valore e voci cambiano insieme
                            // (le voci arrivano dopo il contratto già collegato) e cancellerebbe il contratto.
                            onValueChange={(contractId) => {
                                if (contractId !== "") {
                                    onChange({ contractId: contractId === noContractValue ? "" : contractId });
                                }
                            }}
                        >
                            <SelectTrigger id="contractId" className="w-full">
                                <SelectValue placeholder="Nessun contratto" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={noContractValue}>Nessun contratto</SelectItem>
                                {contractOptions.map((contract) => (
                                    <SelectItem key={contract.id} value={String(contract.id)}>
                                        {formatContractOption(contract)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormField>
                ) : null}

                {deviceChoices.length > 0 && isAssistance && values.contractId !== "" ? (
                    <FormField labelSize="sm" id="customerDeviceId" label="Dispositivo" className="gap-1 lg:col-span-2">
                        <Select
                            value={values.customerDeviceId || noContractValue}
                            onValueChange={(customerDeviceId) => {
                                if (customerDeviceId !== "") {
                                    onChange({
                                        customerDeviceId: customerDeviceId === noContractValue ? "" : customerDeviceId,
                                    });
                                }
                            }}
                        >
                            <SelectTrigger id="customerDeviceId" className="w-full">
                                <SelectValue placeholder="Nessun dispositivo" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value={noContractValue}>Nessun dispositivo</SelectItem>
                                {deviceChoices.map((device) => (
                                    <SelectItem key={device.id} value={String(device.id)}>
                                        {formatDeviceLine(device)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormField>
                ) : null}

                {!withoutProgress ? (
                    <>
                        <InterventionPriceField {...common} />
                        <InterventionPaidField {...common} />
                        <InterventionInvoiceField {...common} />
                        <InterventionInvoicedField {...common} />
                    </>
                ) : null}

                {isAssistance ? <InterventionTimeFields {...common} /> : null}

                {/*
                    Problema e assistenza effettuata affiancati, le note sotto a tutta larghezza;
                    senza problema (consegna materiale) le note stanno accanto al lavoro svolto.
                */}
                {isAssistance ? <InterventionProblemField {...common} /> : null}

                <InterventionDescriptionField {...common} />
                <InterventionNoteField {...common} className={isAssistance ? "self-auto lg:col-span-2" : undefined} />
            </div>
        </FormSection>
    );
};
