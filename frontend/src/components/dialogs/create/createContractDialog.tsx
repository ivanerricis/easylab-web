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
import EuroInput from "@/components/euro-input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
    createCustomer,
    createCustomerDevice,
    createProvider,
    getApiErrorField,
    getApiErrorMessage,
    listContractPackages,
    listCustomerDevices,
    listCustomers,
    listProviders,
    type CustomPackageInput,
} from "@/lib/api";
import { useIsMobile } from "@/hooks/use-mobile";
import {
    contractEndDate,
    contractStatusOptions,
    contractTypeOptions,
    coveredTypesOptionValue,
    coveredTypesOptions,
    customPackageKey,
    formatBillingPeriod,
    formatCoveredTypes,
    formatPackageHours,
    formatPackagePrice,
    formatPackagePriority,
    labHoursNote,
    packagePriorityOptions,
    supportTermMonths,
} from "@/lib/contracts";
import {
    contractFieldOrder,
    emptyContractFormState,
    emptyCustomPackageFormState,
    toContractSubmitValues,
    validateContractForm,
    type ContractFieldErrors,
    type ContractFormField,
    type ContractFormState,
    type CustomPackageFormState,
} from "@/lib/contractForm";
import { parseEuroAmount } from "@/lib/euroAmount";
import { resolveCustomerId } from "@/lib/customerLookup";
import { formatCustomerOption, toCustomerPayload } from "@/lib/customers";
import { fieldErrorAria, hasFormChanged, reportFieldErrors } from "@/lib/formField";
import { formatDeviceLine } from "@/lib/customerDevices";
import { getTodayDateString } from "@/lib/interventions";
import { toProviderPayload } from "@/lib/providers";
import { cn, formatDate } from "@/lib/utils";
import type {
    AssistancePackage,
    ContractDto,
    ContractPackageDto,
    ContractStatus,
    ContractType,
    CustomerDeviceDto,
    CustomerDto,
} from "@/types/dtos";
import { Plus, Save } from "lucide-react";
import { startTransition, useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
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

const formatInitialCustomer = (customer: CustomerDto) => formatCustomerOption(customer);

/**
 * Un gruppo di campi con il suo titolo, per le sezioni affiancate del dialogo su desktop. Un
 * `section` con `h3` (il titolo del dialogo è l'`h2`): chi naviga per titoli salta da un gruppo
 * all'altro.
 */
const ContractFormSection = ({
    title,
    className,
    children,
}: {
    title: string;
    className?: string;
    children: ReactNode;
}) => {
    const titleId = useId();

    return (
        <section aria-labelledby={titleId} className={cn("grid content-start gap-3 rounded-lg border p-3", className)}>
            <h3 id={titleId} className="text-sm font-semibold text-muted-foreground">
                {title}
            </h3>
            {children}
        </section>
    );
};

/** Dal contratto ai campi del modulo: l'inverso di `toContractSubmitValues`. */
const toFormState = (contract: ContractDto): ContractFormState => ({
    type: contract.type,
    status: contract.status,
    termMonths: String(contract.termMonths),
    billingMonths: contract.billingMonths != null ? String(contract.billingMonths) : "3",
    deviceIds: contract.devices.map((device) => device.id),
    note: contract.note ?? "",
    startDate: contract.startDate,
    customer: contract.customerName,
    provider: contract.providerName,
    package: contract.assistance?.package ?? emptyContractFormState("").package,
    custom:
        contract.assistance?.package === customPackageKey
            ? {
                  hours: contract.assistance.includedHours === null ? "" : String(contract.assistance.includedHours),
                  unlimitedHours: contract.assistance.includedHours === null,
                  price: (contract.assistance.priceCents / 100).toFixed(2).replace(".", ","),
                  priority: String(contract.assistance.priority),
                  typology: contract.assistance.typology,
                  coveredTypes: contract.assistance.coveredInterventionTypes,
              }
            : emptyCustomPackageFormState(),
});

/**
 * Il pacchetto personalizzato visto come una voce del listino, per la descrizione e il riepilogo:
 * ore e prezzo letti dalle caselle, `null`/0 finché non sono validi.
 */
const toCustomPackageDto = (custom: CustomPackageFormState): ContractPackageDto => {
    const price = parseEuroAmount(custom.price);

    return {
        key: customPackageKey,
        name: "Personalizzato",
        includedHours: custom.unlimitedHours ? null : Number(custom.hours) || 0,
        priceCents: price && price > 0 ? Math.round(price * 100) : 0,
        period: "contract",
        priority: Number(custom.priority),
        typology: custom.typology.trim(),
    };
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
    // Il listino dei pacchetti arriva dal server all'apertura: `packagesAttempt` serve a riprovare.
    const [packages, setPackages] = useState<ContractPackageDto[]>([]);
    const [packagesStatus, setPackagesStatus] = useState<"loading" | "ready" | "error">("loading");
    const [packagesAttempt, setPackagesAttempt] = useState(0);
    // Etichetta della casella -> id, per i valori scelti dai suggerimenti (e per quelli di partenza):
    // vedi lo stesso meccanismo in `CreateInterventionDialog`.
    const [customerIdByOption, setCustomerIdByOption] = useState<Record<string, number>>({});
    const [providerIdByOption, setProviderIdByOption] = useState<Record<string, number>>({});
    // I dialoghi annidati per creare al volo un cliente o un fornitore, come in `CreateInterventionDialog`.
    const [isCreateCustomerDialogOpen, setIsCreateCustomerDialogOpen] = useState(false);
    const [isCreateProviderDialogOpen, setIsCreateProviderDialogOpen] = useState(false);
    const [isCreateDeviceDialogOpen, setIsCreateDeviceDialogOpen] = useState(false);
    // I dispositivi del cliente scelto, e di quale cliente sono: le caselle spuntate valgono solo se il
    // cliente risolto al salvataggio è lo stesso (vedi `saveContract`).
    const [customerDevices, setCustomerDevices] = useState<CustomerDeviceDto[]>([]);
    const [devicesOwnerId, setDevicesOwnerId] = useState<number | null>(null);
    // Il cliente la cui richiesta è fallita, per dirlo e riprovare (`devicesAttempt`).
    const [devicesErrorId, setDevicesErrorId] = useState<number | null>(null);
    const [devicesAttempt, setDevicesAttempt] = useState(0);
    // I dispositivi creati da qui: vanno salvati anche se l'elenco del cliente non è ancora arrivato.
    const [createdDevices, setCreatedDevices] = useState<CustomerDeviceDto[]>([]);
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
            // L'elenco di un'apertura precedente non vale per la prossima: si azzera chiudendo, quando
            // nessuna richiesta è in corso.
            startTransition(() => {
                setDevicesOwnerId(null);
                setCreatedDevices([]);
            });
            return;
        }

        startTransition(() => {
            const nextFormValues = initialValues
                ? toFormState(initialValues)
                : emptyContractFormState(
                      getTodayDateString(),
                      initialCustomer ? formatInitialCustomer(initialCustomer) : ""
                  );

            setErrors({});
            setStep(0);
            setFormValues(nextFormValues);
            setInitialFormValues(nextFormValues);
            setCustomerIdByOption(
                initialValues
                    ? { [initialValues.customerName]: initialValues.customerId }
                    : initialCustomer
                      ? { [formatInitialCustomer(initialCustomer)]: initialCustomer.id }
                      : {}
            );
            setProviderIdByOption(initialValues ? { [initialValues.providerName]: initialValues.providerId } : {});
        });
    }, [open, initialValues, initialCustomer]);

    useEffect(() => {
        if (!open) {
            return;
        }

        const controller = new AbortController();

        startTransition(() => setPackagesStatus("loading"));

        listContractPackages(controller.signal)
            .then((items) => {
                setPackages(items);
                setPackagesStatus("ready");
            })
            .catch((error) => {
                if (controller.signal.aborted) {
                    return;
                }

                setPackagesStatus("error");
                toast.error(getApiErrorMessage(error, "Impossibile caricare i pacchetti di assistenza"));
            });

        return () => controller.abort();
    }, [open, packagesAttempt]);

    // Il cliente scelto fra i suggerimenti (o creato qui, o di partenza): senza, i dispositivi non hanno
    // un proprietario e la scelta resta spenta. Un cliente scritto a mano si risolve solo al salvataggio.
    const selectedCustomerId = customerIdByOption[formValues.customer] ?? null;

    // Carica i dispositivi del cliente scelto. Le spunte non si toccano: quelle di un altro cliente non
    // compaiono nel suo elenco e si scartano al salvataggio, e tornando indietro si ritrovano.
    useEffect(() => {
        if (!open || selectedCustomerId == null) {
            return;
        }

        const controller = new AbortController();

        startTransition(() => setDevicesErrorId(null));

        listCustomerDevices({ customerId: selectedCustomerId, page: 1, pageSize: 1000, signal: controller.signal })
            .then(({ items }) => {
                // Una risposta del cliente di prima non deve toccare le caselle di quello di adesso.
                if (controller.signal.aborted) {
                    return;
                }

                setCustomerDevices(items);
                setDevicesOwnerId(selectedCustomerId);
            })
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setDevicesErrorId(selectedCustomerId);
                    toast.error(getApiErrorMessage(error, "Impossibile caricare i dispositivi del cliente"));
                }
            });

        return () => controller.abort();
    }, [open, selectedCustomerId, devicesAttempt]);

    /**
     * I dispositivi da tenere per un cliente il cui elenco non è arrivato: quelli che il contratto
     * aveva già, se il cliente è il suo, più quelli creati da qui. Mandare un elenco vuoto li
     * scollegherebbe tutti senza che nessuno l'abbia chiesto; quelli di un altro cliente mai.
     */
    const unloadedDevices = (customerId: number) => [
        ...(initialValues && initialValues.customerId === customerId ? initialValues.devices : []),
        ...createdDevices.filter((device) => device.customerId === customerId),
    ];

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

    const searchCustomers = useCallback(async (query: string, signal: AbortSignal) => {
        const customers = await listCustomers({ pageSize: 8, search: query || undefined, signal });
        const options = customers.items.map((customer) => ({
            id: customer.id,
            label: formatInitialCustomer(customer),
        }));

        setCustomerIdByOption((prev) => ({
            ...prev,
            ...Object.fromEntries(options.map((item) => [item.label, item.id])),
        }));

        return options.map((item) => item.label);
    }, []);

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
                customerId = await resolveCustomerId(
                    customerIdByOption[formValues.customer] ?? null,
                    formValues.customer
                );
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
            // Le caselle spuntate solo se l'elenco è del cliente risolto: se si è cambiato cliente a mano
            // senza sceglierlo dall'elenco, quelle di prima non valgono più.
            const deviceIds =
                devicesOwnerId === customerId
                    ? formValues.deviceIds.filter((id) => customerDevices.some((device) => device.id === id))
                    : unloadedDevices(customerId).map((device) => device.id);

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
    const documentLabel = isDraft ? "Preventivo" : "Contratto";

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
                    onSearch={searchCustomers}
                    isSelectedOption={customerIdByOption[formValues.customer] != null}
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

    const devicesLoaded = selectedCustomerId != null && devicesOwnerId === selectedCustomerId;
    const devicesFailed = selectedCustomerId != null && devicesErrorId === selectedCustomerId && !devicesLoaded;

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
            {devicesFailed ? (
                <div className="flex flex-wrap items-center gap-2">
                    <span role="alert" className="text-sm text-destructive">
                        Impossibile caricare i dispositivi.
                    </span>
                    <Button type="button" variant="outline" size="sm" onClick={() => setDevicesAttempt((n) => n + 1)}>
                        Riprova
                    </Button>
                </div>
            ) : (
                <DeviceMultiSelect
                    aria-labelledby="devices-label"
                    devices={devicesLoaded ? customerDevices : []}
                    selectedIds={formValues.deviceIds}
                    onChange={(deviceIds) => handleChange({ deviceIds })}
                    disabled={selectedCustomerId == null}
                    isLoading={selectedCustomerId != null && !devicesLoaded}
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
                    <Button type="button" variant="outline" size="sm" onClick={() => setPackagesAttempt((n) => n + 1)}>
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
            // Su desktop una griglia regolare di campi della stessa altezza (etichetta più un controllo su
            // una riga): prezzo, ore e priorità sopra; interventi coperti e tipologia (larga) sotto.
            <ContractFormSection
                title="Pacchetto personalizzato"
                className="sm:grid-cols-2 lg:grid-cols-3 [&>h3]:col-span-full"
            >
                <FormField
                    id="customHours"
                    label="Ore incluse"
                    className="gap-1"
                    error={errors.customHours}
                    description="Obbligatorie se non sono illimitate."
                >
                    {/* «Ore illimitate» accanto alla casella e non sotto: sotto la copriva il messaggio d'errore. */}
                    <div className="flex items-center gap-3">
                        <Input
                            id="customHours"
                            {...fieldErrorAria("customHours", errors.customHours)}
                            className="min-w-0 flex-1"
                            inputMode="numeric"
                            value={formValues.custom.unlimitedHours ? "" : formValues.custom.hours}
                            disabled={formValues.custom.unlimitedHours}
                            placeholder={formValues.custom.unlimitedHours ? "Illimitate" : "Es. 30"}
                            onChange={(event) => handleCustomChange({ hours: event.target.value }, "customHours")}
                        />
                        <label className="flex shrink-0 items-center gap-2 text-sm whitespace-nowrap">
                            <Checkbox
                                checked={formValues.custom.unlimitedHours}
                                onCheckedChange={(checked) =>
                                    handleCustomChange({ unlimitedHours: checked === true }, "customHours")
                                }
                            />
                            Illimitate
                        </label>
                    </div>
                </FormField>
                <FormField
                    id="customPrice"
                    label="Prezzo (IVA esclusa)"
                    className="gap-1"
                    required
                    error={errors.customPrice}
                >
                    <EuroInput
                        id="customPrice"
                        {...fieldErrorAria("customPrice", errors.customPrice)}
                        value={formValues.custom.price}
                        placeholder="0,00"
                        onChange={(event) => handleCustomChange({ price: event.target.value }, "customPrice")}
                    />
                </FormField>
                <FormField id="customPriority" label="Priorità d'intervento" className="gap-1">
                    <Select
                        value={formValues.custom.priority}
                        onValueChange={(priority) => priority && handleCustomChange({ priority })}
                    >
                        <SelectTrigger id="customPriority" className="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {packagePriorityOptions.map((priority) => (
                                <SelectItem key={priority} value={String(priority)}>
                                    {formatPackagePriority(priority)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </FormField>
                <FormField
                    id="customCoveredTypes"
                    label="Interventi coperti"
                    description={formValues.custom.coveredTypes.includes("lab") ? labHoursNote : undefined}
                    className="gap-1"
                    required
                    error={errors.customCoveredTypes}
                >
                    <Select
                        value={coveredTypesOptionValue(formValues.custom.coveredTypes)}
                        onValueChange={(value) => {
                            const option = coveredTypesOptions.find((item) => item.value === value);

                            if (option) {
                                handleCustomChange({ coveredTypes: option.types }, "customCoveredTypes");
                            }
                        }}
                    >
                        <SelectTrigger
                            id="customCoveredTypes"
                            {...fieldErrorAria("customCoveredTypes", errors.customCoveredTypes)}
                            className="w-full"
                        >
                            <SelectValue placeholder="Scegli gli interventi coperti" />
                        </SelectTrigger>
                        <SelectContent>
                            {coveredTypesOptions.map((option) => (
                                <SelectItem key={option.value} value={option.value}>
                                    {option.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </FormField>
                <FormField id="customTypology" label="Tipologia" className="gap-1 lg:col-span-2">
                    <Input
                        id="customTypology"
                        value={formValues.custom.typology}
                        maxLength={500}
                        placeholder="Es. Teleassistenza e interventi in laboratorio"
                        onChange={(event) => handleCustomChange({ typology: event.target.value })}
                    />
                </FormField>
            </ContractFormSection>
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

    /** L'ultimo passo su telefono: tutto quello che si sta per salvare, da rileggere. */
    const summaryRows: { label: string; value: string }[] = [
        {
            label: "Documento",
            value: `${documentLabel} · ${contractStatusOptions.find((o) => o.value === formValues.status)?.label ?? ""}`,
        },
        { label: "Cliente", value: formValues.customer || "-" },
        { label: "Fornitore", value: formValues.provider || "-" },
        {
            label: "Tipo",
            value: contractTypeOptions.find((o) => o.value === formValues.type)?.label ?? "",
        },
        {
            label: "Dispositivi",
            // Una riga per dispositivo con tipo e seriale (come nella scheda del contratto): il solo nome
            // non distingue due stampanti uguali. A capo con `whitespace-pre-line` sul valore.
            // Senza l'elenco si mostrano quelli che il salvataggio manderà.
            value:
                (devicesLoaded
                    ? formValues.deviceIds
                          .map((id) => customerDevices.find((device) => device.id === id))
                          .filter((device) => device !== undefined)
                    : selectedCustomerId != null
                      ? unloadedDevices(selectedCustomerId)
                      : []
                )
                    .map(formatDeviceLine)
                    .join("\n") || "-",
        },
        {
            label: "Periodo",
            value: endDate ? `${formatDate(formValues.startDate)} → ${formatDate(endDate)}` : "-",
        },
        ...(formValues.type === "rental"
            ? [{ label: "Fatturazione", value: formatBillingPeriod(Number(formValues.billingMonths)) }]
            : []),
        ...(isAssistance
            ? [
                  {
                      label: "Pacchetto",
                      value: selectedPackage
                          ? `${selectedPackage.name}, ${formatPackageHours(selectedPackage, Number(formValues.termMonths))}, ${formatPackagePrice(selectedPackage)}`
                          : "-",
                  },
                  ...(selectedPackage
                      ? [
                            {
                                label: "Priorità d'intervento",
                                value: formatPackagePriority(selectedPackage.priority),
                            },
                        ]
                      : []),
                  // Quello che il cliente ha davvero scelto nel pacchetto personalizzato: nel listino li
                  // decide il pacchetto, qui no e prima il riepilogo non li mostrava.
                  ...(isCustomPackage
                      ? [
                            {
                                label: "Interventi coperti",
                                value: formatCoveredTypes(formValues.custom.coveredTypes),
                            },
                            { label: "Tipologia", value: formValues.custom.typology.trim() || "-" },
                        ]
                      : []),
              ]
            : []),
        { label: "Note", value: formValues.note.trim() || "-" },
    ];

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
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setPackagesAttempt((n) => n + 1)}
                        >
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
            <dl className="grid gap-3">
                {summaryRows.map((row) => (
                    <div key={row.label} className="grid gap-0.5 border-b pb-2 last:border-b-0">
                        <dt className="text-sm text-muted-foreground">{row.label}</dt>
                        <dd className="text-base font-medium break-words whitespace-pre-line">{row.value}</dd>
                    </div>
                ))}
            </dl>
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
            dei suggerimenti (`formatInitialCustomer`), così vale come scelto dall'elenco e al
            salvataggio non serve nessuna ricerca. */}
            <CreateCustomerDialog
                open={isCreateCustomerDialogOpen}
                onOpenChange={setIsCreateCustomerDialogOpen}
                onSubmit={async (values) => {
                    const createdCustomer = await createCustomer(toCustomerPayload(values));
                    const customerOption = formatInitialCustomer(createdCustomer);

                    setCustomerIdByOption((prev) => ({ ...prev, [customerOption]: createdCustomer.id }));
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

                    setCreatedDevices((prev) => [...prev, created]);

                    // Con l'elenco non ancora arrivato si richiede da capo: la risposta in corso è di prima
                    // della creazione e toglierebbe la spunta al nuovo dispositivo.
                    if (devicesLoaded) {
                        setCustomerDevices((prev) => [...prev, created]);
                    } else {
                        setDevicesAttempt((n) => n + 1);
                    }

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
