import DatePickerField from "@/components/date-picker-field";
import FormField from "@/components/form-field";
import FormSection, { tintedSectionClassName } from "@/components/dialogs/form-section";
import SettlementStatePanel from "@/components/dialogs/settlement-fields";
import TimeField from "@/components/time-field";
import { Button } from "@/components/ui/button";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { InterventionDeviceChoice } from "@/hooks/useInterventionDeviceChoice";
import { Plus } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { fieldErrorAria, fieldProps } from "@/lib/formField";
import {
    contractLinkWarning,
    isCollaboratorRequired,
    isInterventionClosed,
    isLabIntervention,
    type InterventionFieldErrors,
    type InterventionFormState,
} from "@/lib/interventionForm";
import { interventionStatesFor, type InterventionState } from "@/lib/interventionStates";
import {
    interventionDateLabel,
    interventionDescriptionLabel,
    interventionTypeOptions,
    isAssistanceInterventionType,
} from "@/lib/interventions";
import { contractOptionParts } from "@/lib/contracts";
import { formatDeviceDetail } from "@/lib/customerDevices";
import { formatPersonName } from "@/lib/people";
import { cn } from "@/lib/utils";
import type { CollaboratorDto, ContractDto, InterventionType } from "@/types/dtos";
import { useState, type ReactNode } from "react";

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

/** Il valore del menu per "nessun collaboratore": Radix non ammette una voce con valore vuoto. */
const noCollaboratorValue = "none";

/**
 * Il collaboratore: sta nella sezione "Anagrafica", accanto al cliente, che i due dialoghi mostrano in modo diverso.
 * Un intervento in laboratorio aperto può non averlo (compare la voce «Nessuno»): serve alla chiusura.
 */
export const InterventionCollaboratorField = ({
    values,
    errors,
    onChange,
    collaborators,
}: FieldsProps & { collaborators: CollaboratorDto[] }) => {
    const required = isCollaboratorRequired(values);

    return (
        <FormField
            labelSize="sm"
            id="collaboratorId"
            label="Collaboratore"
            className="gap-1"
            required={required}
            error={errors.collaboratorId}
        >
            <Select
                value={values.collaboratorId || (required ? "" : noCollaboratorValue)}
                onValueChange={(collaboratorId) => {
                    // Un valore vuoto non è una scelta: Radix lo emette quando valore e voci cambiano insieme.
                    if (collaboratorId !== "") {
                        onChange({ collaboratorId: collaboratorId === noCollaboratorValue ? "" : collaboratorId });
                    }
                }}
            >
                <SelectTrigger
                    id="collaboratorId"
                    {...fieldErrorAria("collaboratorId", errors.collaboratorId)}
                    className="w-full"
                >
                    <SelectValue placeholder="Seleziona collaboratore" />
                </SelectTrigger>
                <SelectContent>
                    {required ? null : <SelectItem value={noCollaboratorValue}>Nessuno</SelectItem>}
                    {collaborators.map((collaborator) => (
                        <SelectItem key={collaborator.id} value={String(collaborator.id)}>
                            {formatPersonName(collaborator)}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </FormField>
    );
};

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

/**
 * `compact`: alta una riga finché è vuota (cresce scrivendo, `field-sizing-content`), per le note in
 * fondo al laboratorio, dove le quattro righe di serie facevano scorrere il dialogo a 1280×800.
 */
const compactTextareaClassName = "min-h-10";

const InterventionDescriptionField = ({
    values,
    errors,
    onChange,
    compact = false,
}: FieldsProps & { compact?: boolean }) => (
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
            className={cn("resize-none", compact && compactTextareaClassName)}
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
    compact = false,
}: Pick<FieldsProps, "values" | "onChange"> & { className?: string; compact?: boolean }) => (
    <FormField labelSize="sm" id="note" label="Note" className={cn(stretchedTextFieldClassName, className)}>
        <Textarea
            id="note"
            className={cn("resize-none", compact && compactTextareaClassName)}
            rows={4}
            placeholder={
                compact
                    ? "Accordi col cliente, promemoria"
                    : "Annotazioni libere: accordi col cliente, promemoria, materiale da riportare"
            }
            value={values.note}
            onChange={(event) => onChange({ note: event.target.value })}
        />
    </FormField>
);

/**
 * Lo stato dell'intervento con i suoi campi (pagamento, prezzo, fattura): qui si decide solo quali stati
 * offrire, che con un contratto sono Aperto e «Completato (contratto)». Il laboratorio tiene il prezzo
 * in ogni stato tranne «Non dovuto» (`priceMode="always"`), come i vecchi report: spesso si scrive prima di chiudere.
 */
const InterventionStatePanel = ({
    values,
    errors,
    onChange,
    className,
    compact,
}: FieldsProps & { className?: string; compact?: boolean }) => (
    <SettlementStatePanel
        compact={compact}
        values={values}
        errors={errors}
        onChange={onChange}
        priceLabel="Prezzo"
        priceMode={isLabIntervention(values.type) ? "always" : "payment"}
        states={interventionStatesFor(values.contractId !== "")}
        className={className}
    />
);

/**
 * Il riquadro tinto con l'avanzamento della pratica, a destra da `lg` in su: stato e, secondo lo
 * stato, pagamento, prezzo e fattura, le parti che si toccano a ogni chiusura e che a 1280×720
 * restavano sotto la piega. Lo stato decide gli obblighi di orari e assistenza effettuata, che
 * stanno nell'altra colonna.
 */
export const InterventionProgressSection = ({
    compact,
    children,
    ...props
}: FieldsProps & {
    /** Stato a pillole: la colonna stretta del laboratorio (vedi `SettlementStateSelector`). */
    compact?: boolean;
    /** Sotto lo stato, nello stesso riquadro: l'avanzamento del laboratorio. */
    children?: ReactNode;
}) => (
    <FormSection title="Stato e pagamento" className={tintedSectionClassName}>
        <InterventionStatePanel {...props} compact={compact} />
        {children}
    </FormSection>
);

/**
 * Note e assistenza effettuata affiancate, in un riquadro a sé: nel laboratorio stanno in fondo alla
 * colonna sinistra, dopo l'accettazione, perché alla consegna del dispositivo di solito sono vuote.
 */
export const InterventionTextsSection = (props: FieldsProps) => (
    <FormSection title="Note">
        <div className="grid items-start gap-x-4 gap-y-3 lg:grid-cols-2">
            <InterventionNoteField {...props} compact />
            <InterventionDescriptionField {...props} compact />
        </div>
    </FormSection>
);

/**
 * Il nome in evidenza e il dettaglio (tipo, seriale) in grigio, nel menu e nel campo chiuso. Il
 * dettaglio è in `em`: il campo dei dialoghi scrive a 18px e il menu a 14px, e un `text-xs` fisso
 * accanto ai 18px era quasi illeggibile.
 */
const DeviceOptionLabel = ({ device }: { device: InterventionDeviceChoice }) => {
    const detail = formatDeviceDetail(device);

    return (
        <>
            <span className="truncate">{device.name}</span>
            {detail ? <span className="shrink-0 text-[0.8em] text-muted-foreground">{detail}</span> : null}
        </>
    );
};

/**
 * Il contratto con la scadenza più piccola accanto. Nel campo chiuso su telefono la scadenza non c'è
 * (resta nel menu): accanto a lei il nome si riduceva a "#1 Pront…".
 */
const ContractOptionLabel = ({ contract }: { contract: ContractDto }) => {
    const { name, until } = contractOptionParts(contract);

    return (
        <>
            <span className="truncate">{name}</span>
            <span className="shrink-0 text-[0.8em] text-muted-foreground max-sm:in-data-[slot=select-value]:hidden">
                {until}
            </span>
        </>
    );
};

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
    withoutTexts = false,
    withoutSection = false,
    contractOptions,
    contractHint,
    deviceChoices = [],
    showDeviceField = false,
    deviceBlockedHint,
    onCreateDevice,
}: FieldsProps & {
    withoutProgress?: boolean;
    /** Senza assistenza effettuata e note, che stanno in `InterventionTextsSection`. */
    withoutTexts?: boolean;
    /** Solo i campi, senza il riquadro «Intervento»: il laboratorio li mette nel riquadro dell'anagrafica. */
    withoutSection?: boolean;
    /**
     * I contratti di assistenza collegabili (vedi `useLinkableContracts`). Senza, o se è vuoto, il
     * campo non c'è; c'è solo per i tipi che consumano ore, cioè non per la consegna di materiale.
     */
    contractOptions?: ContractDto[];
    /** Perché il menu dei contratti manca pur avendo il cliente dei contratti (vedi `explainNoLinkableContract`). */
    contractHint?: string | null;
    /** I dispositivi del cliente, prima quelli del contratto scelto (vedi `useInterventionDeviceChoice`). */
    deviceChoices?: InterventionDeviceChoice[];
    /** Il campo Dispositivo c'è (fuori dal laboratorio), anche vuoto o in attesa del cliente. */
    showDeviceField?: boolean;
    /**
     * Perché il campo è spento ("Scegli prima il cliente", "Caricamento…"): prima compariva solo a
     * cliente scelto e il modulo saltava in giù. Assente = si sceglie.
     */
    deviceBlockedHint?: string;
    /** Apre il dialogo Nuovo dispositivo del cliente; senza, il «+» non c'è. */
    onCreateDevice?: () => void;
}) => {
    const contractDeviceChoices = deviceChoices.filter((device) => device.inContract);
    const otherDeviceChoices = deviceChoices.filter((device) => !device.inContract);
    const common = { values, errors, onChange };
    const isAssistance = isAssistanceInterventionType(values.type);
    // Il laboratorio non ha orari e il problema lo scrive solo con «Altro» (nella sezione «Accettazione»).
    const hasTimesAndProblem = isAssistance && !isLabIntervention(values.type);
    // Il contratto scelto per un intervento già chiuso con pagamento o fattura non si applica subito:
    // il collegamento toglie quei dati, quindi prima si chiede conferma. Si ricorda anche lo stato a
    // cui si riferiva, così l'avviso sparisce se nel frattempo lo stato cambia.
    const [pendingContract, setPendingContract] = useState<{ contractId: string; state: InterventionState } | null>(
        null
    );
    const warning = pendingContract?.state === values.state ? contractLinkWarning(values.state) : null;

    const fields = (
        <>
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
                                        <ContractOptionLabel contract={contract} />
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

                {/* Uno qualunque dei dispositivi del cliente, con o senza contratto; il laboratorio
                    ha quello del catalogo. C'è anche senza dispositivi, per il «+». */}
                {showDeviceField && !isLabIntervention(values.type) ? (
                    <FormField
                        labelSize="sm"
                        id="customerDeviceId"
                        label="Dispositivo"
                        className="gap-1 lg:col-span-2"
                        description={
                            !deviceBlockedHint && deviceChoices.length === 0
                                ? "Il cliente non ha ancora dispositivi: crealo con «+»."
                                : undefined
                        }
                    >
                        <div className="flex">
                            <Select
                                disabled={deviceBlockedHint != null}
                                value={deviceBlockedHint != null ? "" : values.customerDeviceId || noContractValue}
                                onValueChange={(customerDeviceId) => {
                                    if (customerDeviceId !== "") {
                                        onChange({
                                            customerDeviceId:
                                                customerDeviceId === noContractValue ? "" : customerDeviceId,
                                        });
                                    }
                                }}
                            >
                                <SelectTrigger
                                    id="customerDeviceId"
                                    className={cn("w-full", onCreateDevice ? "rounded-r-none" : undefined)}
                                >
                                    <SelectValue placeholder={deviceBlockedHint ?? "Nessun dispositivo"} />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={noContractValue}>Nessun dispositivo</SelectItem>
                                    {contractDeviceChoices.length > 0 ? (
                                        <SelectGroup>
                                            <SelectLabel>Del contratto</SelectLabel>
                                            {contractDeviceChoices.map((device) => (
                                                <SelectItem key={device.id} value={String(device.id)}>
                                                    <DeviceOptionLabel device={device} />
                                                </SelectItem>
                                            ))}
                                        </SelectGroup>
                                    ) : null}
                                    {otherDeviceChoices.length > 0 ? (
                                        <SelectGroup>
                                            {contractDeviceChoices.length > 0 ? (
                                                <SelectLabel>Altri del cliente</SelectLabel>
                                            ) : null}
                                            {otherDeviceChoices.map((device) => (
                                                <SelectItem key={device.id} value={String(device.id)}>
                                                    <DeviceOptionLabel device={device} />
                                                </SelectItem>
                                            ))}
                                        </SelectGroup>
                                    ) : null}
                                </SelectContent>
                            </Select>
                            {onCreateDevice ? (
                                <Tooltip>
                                    <TooltipTrigger asChild>
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="icon-lg"
                                            className="rounded-l-none border-l-0!"
                                            disabled={deviceBlockedHint != null}
                                            onClick={onCreateDevice}
                                            aria-label="Crea nuovo dispositivo del cliente"
                                        >
                                            <Plus className="size-5" />
                                        </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>Crea nuovo dispositivo del cliente</TooltipContent>
                                </Tooltip>
                            ) : null}
                        </div>
                    </FormField>
                ) : null}

                {!withoutProgress ? <InterventionStatePanel {...common} className="lg:col-span-2" /> : null}

                {hasTimesAndProblem ? <InterventionTimeFields {...common} /> : null}

                {/*
                    Problema e assistenza effettuata affiancati, le note sotto a tutta larghezza;
                    senza problema (consegna materiale) le note stanno accanto al lavoro svolto.
                */}
                {hasTimesAndProblem ? <InterventionProblemField {...common} /> : null}

                {!withoutTexts ? (
                    <>
                        <InterventionDescriptionField {...common} />
                        <InterventionNoteField
                            {...common}
                            className={hasTimesAndProblem ? "self-auto lg:col-span-2" : undefined}
                        />
                    </>
                ) : null}
            </div>
        </>
    );

    return withoutSection ? fields : <FormSection title="Intervento">{fields}</FormSection>;
};
