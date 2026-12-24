import ContractFormSection from "@/components/dialogs/contract-form-section";
import ContractSummary from "@/components/dialogs/contract-summary";
import CustomPackageFields from "@/components/dialogs/custom-package-fields";
import CustomDialog from "@/components/dialogs/customDialog";
import StepProgress from "@/components/dialogs/step-progress";
import DatePickerField from "@/components/date-picker-field";
import FormField from "@/components/form-field";
import { Label } from "@/components/ui/label";
import InputWithAdd from "@/components/inputWithAdd";
import MonthsField from "@/components/months-field";
import SegmentedControl from "@/components/segmented-control";
import CreateCustomerDialog from "@/components/dialogs/create/createCustomerDialog";
import CreateProviderDialog from "@/components/dialogs/create/createProviderDialog";
import CreateCustomerDeviceDialog from "@/components/dialogs/create/createCustomerDeviceDialog";
import DeviceMultiSelect from "@/components/device-multi-select";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
    createCustomer,
    createCustomerDevice,
    createProvider,
    getApiErrorField,
    getApiErrorMessage,
    listProviders,
    type CustomPackageInput,
} from "@/lib/api";
import { useContractDevices } from "@/hooks/useContractDevices";
import { useContractPackages } from "@/hooks/useContractPackages";
import { useCustomerLookup } from "@/hooks/useCustomerLookup";
import { useIsMobile } from "@/hooks/use-mobile";
import {
    contractEndDate,
    contractStatusOptions,
    contractTypeOptions,
    customPackageKey,
    formatPackageHours,
    formatPackagePrice,
    formatPackagePriority,
    supportTermMonths,
} from "@/lib/contracts";
import {
    contractFieldOrder,
    emptyContractFormState,
    toContractFormState,
    toContractSubmitValues,
    toCustomPackageDto,
    validateContractForm,
    type ContractFieldErrors,
    type ContractFormField,
    type ContractFormState,
    type CustomPackageFormState,
} from "@/lib/contractForm";
import { resolveCustomerId } from "@/lib/customerLookup";
import { formatCustomerOption, toCustomerPayload } from "@/lib/customers";
import { fieldErrorAria, hasFormChanged, reportFieldErrors } from "@/lib/formField";
import { getTodayDateString } from "@/lib/interventions";
import { toProviderPayload } from "@/lib/providers";
import { formatDate } from "@/lib/utils";
import type { AssistancePackage, ContractDto, ContractStatus, ContractType, CustomerDto } from "@/types/dtos";
import { Plus, Save } from "lucide-react";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/** I valori che questo dialogo consegna a chi lo apre, con cliente e fornitore già risolti in id. */
export type ContractSubmitValues = {
    type: ContractType;
    status: ContractStatus;
    termMonths: number;
    /** Solo per il noleggio: ogni quanti mesi si fattura; `null` per l'assistenza. */
    billingMonths: number | null;
    /** I dispositivi del cliente coperti, anche nessuno; in modifica sostituiscono l'elenco di prima. */
    deviceIds: number[];
    note: string | null;
    startDate: string;
    customerId: number;
    providerId: number;
    /** Solo per l'assistenza: ore e prezzo li copia il server dal listino, tranne per il personalizzato. */
    assistance: { package: AssistancePackage; custom?: CustomPackageInput } | null;
};

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (values: ContractSubmitValues) => Promise<void> | void;
    mode?: "create" | "edit";
    /** Il contratto da modificare. */
    initialValues?: ContractDto | null;
    /** Il cliente da cui si parte (dalla sua scheda): la casella è già compilata e resta modificabile. */
    initialCustomer?: CustomerDto | null;
};

const CreateContractDialog = ({
    open,
    onOpenChange,
    onSubmit,
    mode = "create",
    initialValues = null,
    initialCustomer = null,
}: Props) => {
    const [formValues, setFormValues] = useState<ContractFormState>(() => emptyContractFormState(""));
    const [initialFormValues, setInitialFormValues] = useState(formValues);
    const [errors, setErrors] = useState<ContractFieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    // Lo stato si aggiorna solo al render successivo, e cliente e fornitore si risolvono in attesa:
    // la ref ferma subito un secondo clic, che altrimenti creerebbe un altro contratto.
    const isSubmittingRef = useRef(false);
    const { packages, status: packagesStatus, retry: retryPackages } = useContractPackages(open);
    // Etichetta della casella -> id, per i valori scelti dai suggerimenti (e per quelli di partenza):
    // vedi lo stesso meccanismo in `CreateInterventionDialog`.
    const customerLookup = useCustomerLookup();
    const { reset: resetCustomerLookup } = customerLookup;
    const [providerIdByOption, setProviderIdByOption] = useState<Record<string, number>>({});
    // I dialoghi annidati per creare al volo un cliente o un fornitore, come in `CreateInterventionDialog`.
    const [isCreateCustomerDialogOpen, setIsCreateCustomerDialogOpen] = useState(false);
    const [isCreateProviderDialogOpen, setIsCreateProviderDialogOpen] = useState(false);
    const [isCreateDeviceDialogOpen, setIsCreateDeviceDialogOpen] = useState(false);
    const isDirty = hasFormChanged(formValues, initialFormValues);
    const isEdit = mode === "edit";
    // Sotto `sm` il modulo diventa a passi, come il report e l'intervento; da `sm` in su è una colonna sola.
    const isStepped = useIsMobile(640);
    const [step, setStep] = useState(0);
    const pendingFocusRef = useRef<ContractFormField | null>(null);
    const contractSteps: { title: string; fields: readonly ContractFormField[] }[] = [
        { title: "Parti", fields: ["customer", "provider"] },
        { title: "Condizioni", fields: ["termMonths", "billingMonths", "startDate"] },
        {
            title: formValues.type === "assistance" ? "Pacchetto" : "Note",
            fields: ["package", "customHours", "customPrice", "customCoveredTypes"],
        },
        { title: "Riepilogo", fields: [] },
    ];
    const isLastStep = !isStepped || step === contractSteps.length - 1;

    useEffect(() => {
        if (!open) {
            return;
        }

        startTransition(() => {
            const nextFormValues = initialValues
                ? toContractFormState(initialValues)
                : emptyContractFormState(
                      getTodayDateString(),
                      initialCustomer ? formatCustomerOption(initialCustomer) : ""
                  );

            setErrors({});
            setStep(0);
            setFormValues(nextFormValues);
            setInitialFormValues(nextFormValues);
            resetCustomerLookup(
                initialValues
                    ? { [initialValues.customerName]: initialValues.customerId }
                    : initialCustomer
                      ? { [formatCustomerOption(initialCustomer)]: initialCustomer.id }
                      : {}
            );
            setProviderIdByOption(initialValues ? { [initialValues.providerName]: initialValues.providerId } : {});
        });
    }, [open, initialValues, initialCustomer, resetCustomerLookup]);

    // Il cliente scelto fra i suggerimenti (o creato qui, o di partenza): senza, i dispositivi non hanno
    // un proprietario e la scelta resta spenta. Un cliente scritto a mano si risolve solo al salvataggio.
    const selectedCustomerId = customerLookup.idOf(formValues.customer);
    const contractDevices = useContractDevices({ open, customerId: selectedCustomerId, contract: initialValues });

    /** Applica i campi cambiati e toglie l'errore a quelli toccati. */
    const handleChange = (patch: Partial<ContractFormState>) => {
        setFormValues((prev) => ({ ...prev, ...patch }));
        setErrors((prev) => {
            const next = { ...prev };
            for (const field of Object.keys(patch)) {
                delete next[field as keyof ContractFieldErrors];
            }
            return next;
        });
    };

    const isCustomPackage = formValues.package === customPackageKey;
    const selectedPackage = isCustomPackage
        ? toCustomPackageDto(formValues.custom)
        : (packages.find((item) => item.key === formValues.package) ?? null);
    // Un pacchetto del listino dura sempre 12 mesi (dal 2026-12-03 anche Remota e Ready, non più
    // mensili): si imposta e si blocca la durata. Il personalizzato no: la durata la sceglie l'utente.
    // Il nome resta `isSupportPackage` perché valeva solo per i Supporto.
    const isSupportPackage =
        formValues.type === "assistance" && !isCustomPackage && selectedPackage?.period === "contract";

    const handlePackageChange = (key: AssistancePackage) =>
        handleChange({
            package: key,
            ...(packages.find((item) => item.key === key)?.period === "contract"
                ? { termMonths: String(supportTermMonths) }
                : {}),
        });

    /** Cambia i campi del personalizzato e toglie l'errore di quello toccato. */
    const handleCustomChange = (patch: Partial<CustomPackageFormState>, field?: ContractFormField) => {
        setFormValues((prev) => ({ ...prev, custom: { ...prev.custom, ...patch } }));

        if (field) {
            setErrors((prev) => {
                const next = { ...prev };
                delete next[field];
                return next;
            });
        }
    };

    const searchProviders = useCallback(async (query: string, signal: AbortSignal) => {
        const providers = await listProviders({ pageSize: 8, search: query || undefined, signal });

        setProviderIdByOption((prev) => ({
            ...prev,
            ...Object.fromEntries(providers.items.map((provider) => [provider.providerName, provider.id])),
        }));

        return providers.items.map((provider) => provider.providerName);
    }, []);

    /**
     * L'id del fornitore scritto nella casella: quello dei suggerimenti, altrimenti una ricerca sul
     * server con il nome esatto (maiuscole a parte). Come per il cliente, un testo che non
     * corrisponde a nessuno non si indovina.
     */
    const resolveProviderId = async (label: string) => {
        const knownId = providerIdByOption[label];

        if (knownId != null) {
            return knownId;
        }

        const { items } = await listProviders({ page: 1, pageSize: 1000, search: label });
        const matches = items.filter((provider) => provider.providerName.toLowerCase() === label.trim().toLowerCase());

        if (matches.length !== 1) {
            throw new Error(
                matches.length === 0
                    ? "Seleziona un fornitore esistente."
                    : "Più fornitori hanno questo nome: sceglilo dai suggerimenti."
            );
        }

        return matches[0].id;
    };

    /** I campi di un passo, per controllare solo quelli quando si preme "Avanti" (vedi `contractSteps`). */
    const stepOfField = (field: ContractFormField) => contractSteps.findIndex((item) => item.fields.includes(field));

    // Il campo da mettere a fuoco quando il passo che lo contiene sarà montato: con un errore in un
    // passo precedente, "Salva" torna lì, e il campo esiste solo dopo il render.
    const focusField = (field: ContractFormField) => {
        const fieldStep = stepOfField(field);

        if (isStepped && fieldStep !== step) {
            pendingFocusRef.current = field;
            setStep(fieldStep);
            return;
        }

        document.getElementById(field)?.focus();
    };

    useEffect(() => {
        if (pendingFocusRef.current) {
            document.getElementById(pendingFocusRef.current)?.focus();
            pendingFocusRef.current = null;
        }
    }, [step]);

    const handleConfirm = async () => {
        if (isSubmittingRef.current) {
            return;
        }

        // Tutti gli errori in un colpo solo, ciascuno accanto al proprio campo.
        const nextErrors: ContractFieldErrors = validateContractForm(formValues, { isSupportPackage });

        // A metà del percorso a passi si controllano solo i campi del passo visibile: segnalare come
        // sbagliato un campo che non si è ancora visto non servirebbe a niente.
        if (!isLastStep) {
            const stepErrors: ContractFieldErrors = {};

            for (const field of contractSteps[step].fields) {
                stepErrors[field] = nextErrors[field];
            }

            if (reportFieldErrors(stepErrors, contractFieldOrder, setErrors, focusField)) {
                return;
            }

            setStep(step + 1);
            return;
        }

        isSubmittingRef.current = true;
        setIsSubmitting(true);

        try {
            await saveContract(nextErrors);
        } finally {
            isSubmittingRef.current = false;
            setIsSubmitting(false);
        }
    };

    /** Risolve cliente e fornitore e salva; gli errori li mostra lui. */
    const saveContract = async (nextErrors: ContractFieldErrors) => {
        let customerId: number | null = null;
        let providerId: number | null = null;

        // Cliente e fornitore si risolvono solo se il testo c'è: quello vuoto ha già il suo errore.
        if (!nextErrors.customer) {
            try {
                customerId = await resolveCustomerId(customerLookup.idOf(formValues.customer), formValues.customer);
            } catch (error) {
                nextErrors.customer = getApiErrorMessage(error, "Impossibile verificare il cliente");
            }
        }

        if (!nextErrors.provider) {
            try {
                providerId = await resolveProviderId(formValues.provider);
            } catch (error) {
                nextErrors.provider = getApiErrorMessage(error, "Impossibile verificare il fornitore");
            }
        }

        if (
            reportFieldErrors(nextErrors, contractFieldOrder, setErrors, focusField) ||
            customerId == null ||
            providerId == null
        ) {
            return;
        }

        try {
            const deviceIds = contractDevices.toSave(customerId, formValues.deviceIds).map((device) => device.id);

            await onSubmit(toContractSubmitValues(formValues, customerId, providerId, deviceIds));
            onOpenChange(false);
            toast.success(isEdit ? "Contratto aggiornato con successo" : "Contratto creato con successo");
        } catch (error) {
            // Il rifiuto della durata (il Supporto vuole 12 mesi) sta sotto il suo campo, non in un toast.
            if (getApiErrorField(error) === "termMonths") {
                reportFieldErrors(
                    { termMonths: getApiErrorMessage(error, "Durata non valida") },
                    contractFieldOrder,
                    setErrors,
                    focusField
                );
            } else {
                toast.error(getApiErrorMessage(error, "Impossibile salvare il contratto"));
            }
        }
    };

    const isAssistance = formValues.type === "assistance";
    const isDraft = formValues.status === "draft";
    const endDate = contractEndDate(formValues.startDate, Number(formValues.termMonths));

    // I campi sono gli stessi a tutte le larghezze: cambia solo come si dispongono. Da `sm` in su
    // stanno tutti in una colonna (il tipo per primo, che decide cosa compare dopo); sotto `sm` si
    // procede a passi, come il report e l'intervento, con un riepilogo da rileggere prima di salvare.
    const typeField = (
        <FormField id="type" label="Tipo" className="gap-1">
            {/* Il tipo non si cambia dopo la creazione: il server lo rifiuta, e i dati del pacchetto di
            un'assistenza non avrebbero dove andare in un noleggio. */}
            <SegmentedControl
                id="type"
                aria-label="Tipo"
                value={formValues.type}
                options={contractTypeOptions}
                disabled={isEdit}
                onChange={(type) => handleChange({ type })}
                className="w-full"
            />
            {isEdit ? <p className="text-xs text-muted-foreground">Il tipo non si cambia dopo la creazione.</p> : null}
        </FormField>
    );

    const customerField = (
        <FormField id="customer" label="Cliente" className="gap-1" required error={errors.customer}>
            <div className="flex">
                <InputWithAdd
                    id="customer"
                    {...fieldErrorAria("customer", errors.customer)}
                    placeholder="Cliente"
                    inputClassName="rounded-r-none"
                    value={formValues.customer}
                    onSearch={customerLookup.search}
                    isSelectedOption={customerLookup.idOf(formValues.customer) != null}
                    onChange={(customer) => handleChange({ customer })}
                    required
                />
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon-lg"
                            className="rounded-l-none border-l-0!"
                            onClick={() => setIsCreateCustomerDialogOpen(true)}
                            aria-label="Crea nuovo cliente"
                        >
                            <Plus className="size-5" />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>Crea nuovo cliente</TooltipContent>
                </Tooltip>
            </div>
        </FormField>
    );

    const providerField = (
        <FormField id="provider" label="Fornitore" className="gap-1" required error={errors.provider}>
            <div className="flex">
                <InputWithAdd
                    id="provider"
                    {...fieldErrorAria("provider", errors.provider)}
                    placeholder="Fornitore"
                    inputClassName="rounded-r-none"
                    value={formValues.provider}
                    onSearch={searchProviders}
                    isSelectedOption={providerIdByOption[formValues.provider] != null}
                    onChange={(provider) => handleChange({ provider })}
                    required
                />
                <Tooltip>
                    <TooltipTrigger asChild>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon-lg"
                            className="rounded-l-none border-l-0!"
                            onClick={() => setIsCreateProviderDialogOpen(true)}
                            aria-label="Crea nuovo fornitore"
                        >
                            <Plus className="size-5" />
                        </Button>
                    </TooltipTrigger>
                    <TooltipContent>Crea nuovo fornitore</TooltipContent>
                </Tooltip>
            </div>
        </FormField>
    );

    // L'elenco dispositivi è un gruppo di caselle, non un campo con un `id` a cui legare l'etichetta
    // (un `htmlFor` qui non puntava a niente): l'etichetta dà il nome al gruppo dell'elenco con
    // `aria-labelledby` e, cliccata, porta il focus sulla prima casella, come farebbe con un campo.
    const deviceField = (
        <div className="grid gap-1">
            <Label
                id="devices-label"
                className="text-lg"
                onClick={(event) => {
                    event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="checkbox"]')?.focus();
                }}
            >
                Dispositivi coperti
            </Label>
            {contractDevices.failed ? (
                <div className="flex flex-wrap items-center gap-2">
                    <span role="alert" className="text-sm text-destructive">
                        Impossibile caricare i dispositivi.
                    </span>
                    <Button type="button" variant="outline" size="sm" onClick={contractDevices.retry}>
                        Riprova
                    </Button>
                </div>
            ) : (
                <DeviceMultiSelect
                    aria-labelledby="devices-label"
                    devices={contractDevices.devices}
                    selectedIds={formValues.deviceIds}
                    onChange={(deviceIds) => handleChange({ deviceIds })}
                    disabled={selectedCustomerId == null}
                    isLoading={selectedCustomerId != null && !contractDevices.loaded}
                    onCreate={() => setIsCreateDeviceDialogOpen(true)}
                />
            )}
        </div>
    );

    const assistanceFields = isAssistance ? (
        <FormField
            id="package"
            label="Pacchetto"
            className="gap-1"
            required
            error={errors.package}
            description={
                isCustomPackage ? (
                    "Scegli tu ore, prezzo, priorità e interventi coperti; la durata è libera. Vale solo per questo contratto."
                ) : selectedPackage ? (
                    <span className="grid gap-0.5">
                        <span>
                            {formatPackageHours(selectedPackage)} · {formatPackagePrice(selectedPackage)}
                        </span>
                        <span>Priorità d&apos;intervento: {formatPackagePriority(selectedPackage.priority)}</span>
                        <span>{selectedPackage.typology}</span>
                    </span>
                ) : packagesStatus === "loading" ? (
                    "Caricamento dei pacchetti..."
                ) : null
            }
        >
            {packagesStatus === "error" ? (
                <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm text-destructive">Impossibile caricare i pacchetti.</span>
                    <Button type="button" variant="outline" size="sm" onClick={retryPackages}>
                        Riprova
                    </Button>
                </div>
            ) : (
                <Select
                    value={selectedPackage ? formValues.package : ""}
                    // Radix può richiamare `onValueChange("")` quando valore e voci cambiano insieme (apertura in
                    // modifica, listino appena arrivato): un valore vuoto non è una scelta.
                    onValueChange={(value) => value && handlePackageChange(value as AssistancePackage)}
                    disabled={packagesStatus === "loading"}
                >
                    <SelectTrigger id="package" {...fieldErrorAria("package", errors.package)} className="w-full">
                        <SelectValue
                            placeholder={packagesStatus === "loading" ? "Caricamento..." : "Seleziona pacchetto"}
                        />
                    </SelectTrigger>
                    <SelectContent>
                        {packages.map((item) => (
                            <SelectItem key={item.key} value={item.key}>
                                {item.name}
                            </SelectItem>
                        ))}
                        <SelectItem value={customPackageKey}>Personalizzato</SelectItem>
                    </SelectContent>
                </Select>
            )}
        </FormField>
    ) : null;

    const customPackageFields =
        isAssistance && isCustomPackage ? (
            <CustomPackageFields custom={formValues.custom} errors={errors} onChange={handleCustomChange} />
        ) : null;

    const startDateField = (
        <FormField id="startDate" label="Data inizio" className="gap-1" required error={errors.startDate}>
            <DatePickerField
                id="startDate"
                {...fieldErrorAria("startDate", errors.startDate)}
                value={formValues.startDate}
                onValueChange={(startDate) => handleChange({ startDate })}
            />
        </FormField>
    );

    const draftHint = isDraft
        ? "Da bozza il PDF è un preventivo: passa a Attivo quando il cliente accetta."
        : "Il PDF è un contratto. Con stato Bozza diventa un preventivo.";

    const statusField = (
        // La spiegazione della bozza sta qui, dove si sceglie lo stato: nel Riepilogo arrivava a cose fatte.
        <FormField id="status" label="Stato" className="gap-1" description={draftHint}>
            <Select
                value={formValues.status}
                onValueChange={(status) => handleChange({ status: status as ContractStatus })}
            >
                <SelectTrigger id="status" className="w-full">
                    <SelectValue placeholder="Seleziona stato" />
                </SelectTrigger>
                <SelectContent>
                    {contractStatusOptions.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                            {option.label}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </FormField>
    );

    const termField = (
        <MonthsField
            id="termMonths"
            label="Durata"
            className="gap-1"
            value={formValues.termMonths}
            onChange={(termMonths) => handleChange({ termMonths })}
            error={errors.termMonths}
            disabled={isSupportPackage}
            description={isSupportPackage ? "Il pacchetto di assistenza dura sempre 12 mesi" : undefined}
        />
    );

    const billingField =
        formValues.type === "rental" ? (
            <MonthsField
                id="billingMonths"
                label="Periodo di fatturazione"
                className="gap-1"
                value={formValues.billingMonths}
                onChange={(billingMonths) => handleChange({ billingMonths })}
                error={errors.billingMonths}
            />
        ) : null;

    const noteField = (
        <FormField id="note" label="Note" className="gap-1">
            <Textarea
                id="note"
                className="resize-none"
                // Su desktop sta su tutta la larghezza sotto le sezioni: due righe bastano.
                rows={isStepped ? 3 : 2}
                placeholder="Annotazioni libere sul contratto"
                value={formValues.note}
                onChange={(event) => handleChange({ note: event.target.value })}
            />
        </FormField>
    );

    /** La fine e il tipo di documento che ne uscirà, mentre si compila: prima non si vedevano fino al salvataggio. */
    const periodSummary = (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border bg-muted/40 px-3 py-2 text-base">
            <span>
                Scade il <strong className="font-semibold">{endDate ? formatDate(endDate) : "-"}</strong>
            </span>
            <span className="text-muted-foreground">{isDraft ? "Preventivo (bozza)" : "Contratto"}</span>
        </div>
    );

    // "Salva" resta spento finché il listino non è arrivato, ma l'errore sta nel passo Pacchetto: chi è
    // già al Riepilogo vedrebbe un pulsante spento senza sapere perché. Qui si dice il motivo e si offre
    // di riprovare o di tornare al passo del pacchetto.
    const packagesBlockHint =
        isAssistance && packagesStatus !== "ready" ? (
            packagesStatus === "error" ? (
                <div role="alert" className="grid gap-2 rounded-lg border border-destructive/40 px-3 py-2">
                    <p className="text-sm text-destructive">
                        Non puoi salvare: il listino dei pacchetti non si è caricato.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <Button type="button" variant="outline" size="sm" onClick={retryPackages}>
                            Riprova
                        </Button>
                        <Button type="button" variant="ghost" size="sm" onClick={() => setStep(stepOfField("package"))}>
                            Vai al pacchetto
                        </Button>
                    </div>
                </div>
            ) : (
                <p className="text-sm text-muted-foreground">Caricamento dei pacchetti: poi potrai salvare.</p>
            )
        ) : null;

    const summary = (
        <div className="grid gap-3">
            {packagesBlockHint}
            <ContractSummary
                formValues={formValues}
                selectedPackage={selectedPackage}
                devices={
                    selectedCustomerId == null ? [] : contractDevices.toSave(selectedCustomerId, formValues.deviceIds)
                }
            />
        </div>
    );

    return (
        <>
            <CustomDialog
                open={open}
                onOpenChange={onOpenChange}
                isDirty={isDirty}
                title={isEdit && initialValues ? `Modifica contratto #${initialValues.id}` : "Nuovo contratto"}
                // Sotto `sm`, dove si procede a passi, il dialogo è ancorato in alto e ha un'altezza fissa
                // (come l'intervento): i campi scorrono dentro e i pulsanti restano fermi in fondo.
                // Da `sm` in su è largo quanto serve alle sezioni affiancate (vedi sotto); su schermo
                // largo un po' di più, perché i nomi delle aziende con il referente non stiano stretti.
                contentClassName="max-sm:top-4 max-sm:h-[min(44rem,calc(100dvh-2rem))] max-sm:translate-y-0 sm:max-w-3xl lg:max-w-[78rem]"
                confirmLabel={isLastStep ? (isSubmitting ? "Salvataggio..." : "Salva") : "Avanti"}
                confirmIcon={isLastStep ? Save : undefined}
                cancelLabel={isStepped && step > 0 ? "Indietro" : "Annulla"}
                onCancel={() => (isStepped && step > 0 ? setStep(step - 1) : onOpenChange(false))}
                onConfirm={() => void handleConfirm()}
                cancelDisabled={isSubmitting}
                // Senza listino un contratto di assistenza partirebbe col pacchetto predefinito senza
                // che nessuno l'abbia scelto: si salva solo quando i pacchetti sono arrivati.
                confirmDisabled={
                    isSubmitting || (isLastStep && formValues.type === "assistance" && packagesStatus !== "ready")
                }
                content={
                    // Niente scroll proprio, né un'altezza massima calcolata a mano: a scorrere è il
                    // corpo di `CustomDialog`, l'unico, dentro un dialogo alto al massimo lo schermo.
                    <div className="grid content-start gap-4 max-sm:min-h-0 max-sm:flex-1">
                        {isStepped ? (
                            <>
                                <StepProgress steps={contractSteps.map((item) => item.title)} current={step} />
                                {step === 0 ? (
                                    <>
                                        {typeField}
                                        {customerField}
                                        {providerField}
                                        {deviceField}
                                    </>
                                ) : null}
                                {step === 1 ? (
                                    <>
                                        {termField}
                                        {billingField}
                                        {startDateField}
                                        {statusField}
                                        {periodSummary}
                                    </>
                                ) : null}
                                {step === 2 ? (
                                    <>
                                        {assistanceFields}
                                        {customPackageFields}
                                        {noteField}
                                    </>
                                ) : null}
                                {step === 3 ? summary : null}
                            </>
                        ) : (
                            // Da `sm` in su tre sezioni affiancate (Parti, Pacchetto o Noleggio, Periodo),
                            // tipo sopra e note sotto su tutta la larghezza: tutto in vista senza
                            // scorrere. In una colonna sola i dieci campi superavano l'altezza dello
                            // schermo e il dialogo scorreva. Fra `sm` e `lg` le sezioni vanno su due
                            // colonne, con il Periodo sotto su tutta la riga.
                            <>
                                {typeField}
                                {/* Senza `items-start`: le tre sezioni si allungano alla più alta, e i bordi
                                    finiscono alla stessa altezza anche se Pacchetto e Periodo hanno meno campi.
                                    Le Parti sono più larghe: cliente e fornitore hanno i nomi più lunghi. */}
                                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr]">
                                    <ContractFormSection title="Parti">
                                        {customerField}
                                        {providerField}
                                        {deviceField}
                                    </ContractFormSection>
                                    <ContractFormSection title={isAssistance ? "Pacchetto" : "Noleggio"}>
                                        {isAssistance ? assistanceFields : billingField}
                                    </ContractFormSection>
                                    <ContractFormSection title="Periodo" className="sm:col-span-2 lg:col-span-1">
                                        {startDateField}
                                        <div className="grid items-start gap-3 sm:grid-cols-2">
                                            {termField}
                                            {statusField}
                                        </div>
                                        {periodSummary}
                                    </ContractFormSection>
                                    {/* Il pacchetto personalizzato ha sei campi: nella colonna stretta del
                                        Pacchetto non ci stanno, quindi vanno su tutta la riga sotto le sezioni. */}
                                    {customPackageFields ? (
                                        <div className="grid sm:col-span-2 lg:col-span-3">{customPackageFields}</div>
                                    ) : null}
                                </div>
                                {noteField}
                            </>
                        )}
                    </div>
                }
            />

            {/* Il cliente o il fornitore appena creato è già risolto: lo si registra con la stessa etichetta
            dei suggerimenti (`formatCustomerOption`), così vale come scelto dall'elenco e al
            salvataggio non serve nessuna ricerca. */}
            <CreateCustomerDialog
                open={isCreateCustomerDialogOpen}
                onOpenChange={setIsCreateCustomerDialogOpen}
                onSubmit={async (values) => {
                    const createdCustomer = await createCustomer(toCustomerPayload(values));
                    const customerOption = formatCustomerOption(createdCustomer);

                    customerLookup.remember(customerOption, createdCustomer.id);
                    handleChange({ customer: customerOption });
                }}
            />

            {/* Il dispositivo appena creato è del cliente scelto, ed è già selezionato nell'elenco. */}
            <CreateCustomerDeviceDialog
                open={isCreateDeviceDialogOpen}
                onOpenChange={setIsCreateDeviceDialogOpen}
                customerName={formValues.customer}
                onSubmit={async (values) => {
                    if (selectedCustomerId == null) {
                        return;
                    }

                    const created = await createCustomerDevice({ ...values, customerId: selectedCustomerId });

                    contractDevices.addCreated(created);
                    handleChange({ deviceIds: [...formValues.deviceIds, created.id] });
                }}
            />

            <CreateProviderDialog
                open={isCreateProviderDialogOpen}
                onOpenChange={setIsCreateProviderDialogOpen}
                onSubmit={async (values) => {
                    const createdProvider = await createProvider(toProviderPayload(values));

                    setProviderIdByOption((prev) => ({ ...prev, [createdProvider.providerName]: createdProvider.id }));
                    handleChange({ provider: createdProvider.providerName });
                }}
            />
        </>
    );
};

export default CreateContractDialog;
