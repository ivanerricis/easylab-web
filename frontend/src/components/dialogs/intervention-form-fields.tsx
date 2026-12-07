import DatePickerField from "@/components/date-picker-field";
import EuroInput from "@/components/euro-input";
import FormField from "@/components/form-field";
import FormSection, { tintedSectionClassName } from "@/components/dialogs/form-section";
import InterventionStateSelector from "@/components/intervention-state-selector";
import OptionSelector, { type SelectorOption } from "@/components/option-selector";
import TimeField from "@/components/time-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { fieldErrorAria, fieldProps } from "@/lib/formField";
import {
    contractLinkWarning,
    invoiceNumberMaxLength,
    isInterventionClosed,
    type InterventionFieldErrors,
    type InterventionFormState,
} from "@/lib/interventionForm";
import { stateHasPayment, stateHasPrice, type InterventionState } from "@/lib/interventionStates";
import {
    getTodayDateString,
    interventionDateLabel,
    interventionDescriptionLabel,
    interventionTypeOptions,
    isAssistanceInterventionType,
} from "@/lib/interventions";
import { formatContractOption } from "@/lib/contracts";
import { formatDeviceLine } from "@/lib/customerDevices";
import { formatPersonName } from "@/lib/people";
import { cn } from "@/lib/utils";
import type { CollaboratorDto, ContractDto, InterventionType, LinkedDeviceDto, PaymentMethod } from "@/types/dtos";
import { useState } from "react";
import { Banknote, CreditCard, ReceiptText } from "lucide-react";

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
 * Orari e assistenza effettuata si chiedono solo a intervento non più aperto: prima restano compilabili
 * ma senza asterisco, che segue `values.state` anche quando lo Stato sta in un altro riquadro (o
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
                required={isInterventionClosed(values.state)}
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
        required={isInterventionClosed(values.state)}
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

/** Il prezzo compare solo con contanti o carta (vedi `stateHasPrice`) ed è obbligatorio: lo stato lo decide il pannello. */
const InterventionPriceField = ({ values, errors, onChange }: FieldsProps) => (
    <FormField labelSize="sm" id="price" label="Prezzo" className="gap-1" required error={errors.price}>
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
const InterventionPaymentField = ({ values, errors, onChange }: FieldsProps) => {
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
const InterventionInvoiceFields = ({ values, errors, onChange }: FieldsProps) => (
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
 * Lo stato dell'intervento e, sotto, solo i campi che quello stato richiede: come si è pagato
 * (Pagato, Da fatturare, Fatturato), il prezzo (solo con contanti o carta) e numero e data della
 * fattura (Fatturato). Cambiando stato gli altri valori restano nel modulo, così un ripensamento non
 * li fa perdere; al salvataggio il server toglie ciò che lo stato non prevede.
 */
const InterventionStatePanel = (props: FieldsProps & { className?: string }) => {
    const { values, onChange, className } = props;
    const { state, paymentMethod } = values;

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
        <div className={cn("grid min-h-[31rem] content-start items-start gap-4", className)}>
            <FormField labelSize="sm" id="state" label="Stato" className="gap-1">
                <InterventionStateSelector
                    id="state"
                    value={state}
                    onValueChange={handleStateChange}
                    hasContract={values.contractId !== ""}
                />
            </FormField>
            {stateHasPayment(state) ? <InterventionPaymentField {...props} /> : null}
            {stateHasPrice(state, paymentMethod) ? <InterventionPriceField {...props} /> : null}
            {state === "invoiced" ? <InterventionInvoiceFields {...props} /> : null}
        </div>
    );
};

/**
 * Il riquadro tinto con l'avanzamento della pratica, a destra da `lg` in su: stato e, secondo lo
 * stato, pagamento, prezzo e fattura, le parti che si toccano a ogni chiusura e che a 1280×720
 * restavano sotto la piega. Lo stato decide gli obblighi di orari e assistenza effettuata, che
 * stanno nell'altra colonna.
 */
export const InterventionProgressSection = (props: FieldsProps) => (
    <FormSection title="Stato e pagamento" className={tintedSectionClassName}>
        <InterventionStatePanel {...props} />
    </FormSection>
);

/**
 * La sezione "Intervento". Con `withoutProgress` toglie lo stato con i suoi campi (pagamento, prezzo, fattura),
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
    // Il contratto scelto per un intervento già chiuso con pagamento o fattura non si applica subito:
    // il collegamento toglie quei dati, quindi prima si chiede conferma. Si ricorda anche lo stato a
    // cui si riferiva, così l'avviso sparisce se nel frattempo lo stato cambia.
    const [pendingContract, setPendingContract] = useState<{ contractId: string; state: InterventionState } | null>(
        null
    );
    const warning = pendingContract?.state === values.state ? contractLinkWarning(values.state) : null;

    return (
        <FormSection title="Intervento">
            {/*
                `items-start` in tutte le griglie di campi: quando un campo mostra l'errore sotto di
                sé la riga si allunga, e senza le celle vicine si stiravano con lei spingendo in giù
                etichetta e campo.
            */}
            <div className="grid items-start gap-x-4 gap-y-3 lg:grid-cols-2">
                <InterventionTypeField {...common} />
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
                                if (contractId === "") {
                                    return;
                                }

                                if (contractId !== noContractValue && contractLinkWarning(values.state) != null) {
                                    setPendingContract({ contractId, state: values.state });
                                    return;
                                }

                                setPendingContract(null);
                                onChange({ contractId: contractId === noContractValue ? "" : contractId });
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

                {warning && pendingContract ? (
                    <div
                        role="alert"
                        className="grid gap-3 rounded-md border border-status-yellow bg-status-yellow/10 p-3 text-sm lg:col-span-2"
                    >
                        <p>{warning}</p>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                size="sm"
                                onClick={() => {
                                    onChange({ contractId: pendingContract.contractId, state: "contract" });
                                    setPendingContract(null);
                                }}
                            >
                                Collega e togli pagamento
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => setPendingContract(null)}>
                                Annulla
                            </Button>
                        </div>
                    </div>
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

                {!withoutProgress ? <InterventionStatePanel {...common} className="lg:col-span-2" /> : null}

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
