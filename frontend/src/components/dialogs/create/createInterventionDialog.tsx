import CustomDialog from "@/components/dialogs/customDialog";
import FormField from "@/components/form-field";
import FormSection from "@/components/dialogs/form-section";
import { fieldErrorAria, hasFormChanged, reportFieldErrors } from "@/lib/formField";
import { formatCustomerOption, toCustomerPayload } from "@/lib/customers";
import { findCustomerByText } from "@/lib/customerLookup";
import CreateCustomerDialog from "@/components/dialogs/create/createCustomerDialog";
import {
    InterventionCollaboratorField,
    InterventionDetailsSection,
    InterventionProgressSection,
    InterventionTextsSection,
} from "@/components/dialogs/intervention-form-fields";
import {
    InterventionLabAcceptanceSection,
    InterventionLabProgressInlineFields,
    InterventionLabProgressTintedSection,
    InterventionLabTechnicianSection,
} from "@/components/dialogs/intervention-lab-fields";
import StepProgress from "@/components/dialogs/step-progress";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAuth } from "@/components/use-auth";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import InputWithAdd from "@/components/inputWithAdd";
import { createCustomer, createCustomerDevice, getApiErrorMessage, listCollaborators, listCustomers } from "@/lib/api";
import CreateCustomerDeviceDialog from "@/components/dialogs/create/createCustomerDeviceDialog";
import {
    applyInterventionPatch,
    emptyInterventionFormState,
    interventionFieldOrder,
    isLabIntervention,
    toInterventionSubmitFields,
    validateInterventionForm,
    type InterventionFieldErrors,
    type InterventionFormState,
    type InterventionLabSubmitFields,
} from "@/lib/interventionForm";
import { stateHasPayment } from "@/lib/interventionStates";
import { getTodayDateString } from "@/lib/interventions";
import { cn } from "@/lib/utils";
import { useInterventionDeviceChoice } from "@/hooks/useInterventionDeviceChoice";
import { useLinkableContracts } from "@/hooks/useLinkableContracts";
import type {
    CollaboratorDto,
    CustomerDto,
    InterventionSettlement,
    InterventionType,
    PaymentMethod,
} from "@/types/dtos";
import { Plus, Save } from "lucide-react";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

export type CreateInterventionSubmitValues = {
    type: InterventionType;
    /** `null` = aperto; altrimenti la chiusura scelta (il server ricava lo stato da qui). */
    settlement: InterventionSettlement | null;
    /** `null` quando l'intervento è ancora aperto: il lavoro non è ancora stato svolto. */
    description: string | null;
    problem: string | null;
    note: string | null;
    /** Solo con contanti o carta; altrimenti `null`. */
    price: number | null;
    /** Come si è pagato; `non_paid` per «Con la fattura» e dove il pagamento non conta. */
    paymentMethod: PaymentMethod;
    /** Numero e data (YYYY-MM-DD) della fattura: solo con Fatturato. */
    invoiceNumber: string | null;
    invoiceDate: string | null;
    customer: string;
    customerId: number | null;
    /** `null` solo per un intervento in laboratorio aperto. */
    collaboratorId: number | null;
    /** Il contratto di assistenza a cui imputare le ore; `null` se nessuno. */
    contractId: number | null;
    /** Il dispositivo del contratto su cui si interviene; `null` se nessuno. */
    customerDeviceId: number | null;
    interventionDate: string | null;
    startTime: string | null;
    endTime: string | null;
} & InterventionLabSubmitFields;

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (values: CreateInterventionSubmitValues) => Promise<void> | void;
    initialDate?: string;
    /** Il tipo di partenza (di default la consegna di materiale): «Nuovo intervento in laboratorio» parte da `lab`. */
    initialType?: InterventionType;
    /**
     * Il cliente da cui si parte, quando il dialogo si apre dalla sua scheda: la casella è già
     * compilata e il cliente già risolto, e resta modificabile. Il modulo non conta come
     * modificato finché non lo si cambia.
     */
    initialCustomer?: CustomerDto | null;
};

type FormValues = InterventionFormState & { customer: string };

type FieldErrors = InterventionFieldErrors & { customer?: string };

/** L'ordine in cui i campi stanno nel dialogo: decide su quale si posa il focus. */
const fieldOrder = ["customer", ...interventionFieldOrder] as const;

type FieldKey = (typeof fieldOrder)[number];

type InterventionStep = { title: string; fields: readonly FieldKey[] };

/**
 * Su telefono il modulo intero era lungo quattro schermate. Sotto `sm` diventa a passi: una parte
 * alla volta, "Avanti" controlla solo i campi di quella, "Salva" all'ultimo. Da `sm` in su resta tutto in
 * una pagina. Il laboratorio ha un passo in più (accettazione, avanzamento, tecnico esterno), dopo
 * «Intervento» dove si sceglie il tipo; senza orari né problema, che per il laboratorio sono altrove.
 */
const interventionSteps: InterventionStep[] = [
    { title: "Anagrafica", fields: ["customer", "collaboratorId"] },
    {
        title: "Intervento",
        fields: [
            "interventionDate",
            "startTime",
            "endTime",
            "problem",
            "description",
            "paymentMethod",
            "price",
            "invoiceNumber",
            "invoiceDate",
        ],
    },
];
const labSteps: InterventionStep[] = [
    interventionSteps[0],
    {
        title: "Intervento",
        fields: ["interventionDate", "description", "paymentMethod", "price", "invoiceNumber", "invoiceDate"],
    },
    {
        title: "Laboratorio",
        fields: ["deviceId", "issueId", "problem", "charger", "dataBackup", "technicianPrice"],
    },
];
const stepsFor = (type: InterventionType) => (isLabIntervention(type) ? labSteps : interventionSteps);
const stepOfField = (steps: InterventionStep[], field: FieldKey) =>
    steps.findIndex((item) => item.fields.includes(field));

/**
 * Il modulo come si presenta all'apertura. Nella quasi totalità dei casi l'intervento è di oggi;
 * resta comunque modificabile, e `initialDate` (slot cliccato nel calendario) ha la precedenza.
 */
const buildEmptyFormValues = (
    initialDate?: string,
    initialCustomerOption = "",
    defaultCollaboratorId = "",
    initialType: InterventionType = "material_delivery"
): FormValues => ({
    ...emptyInterventionFormState(initialDate ?? getTodayDateString()),
    type: initialType,
    customer: initialCustomerOption,
    // Il collaboratore collegato all'account di chi crea: è nei valori di partenza e non una modifica
    // dell'utente, quindi chiudere subito il dialogo non chiede di buttare niente.
    collaboratorId: defaultCollaboratorId,
});

const CreateInterventionDialog = ({
    open,
    onOpenChange,
    onSubmit,
    initialDate,
    initialType = "material_delivery",
    initialCustomer = null,
}: Props) => {
    const { user } = useAuth();
    const defaultCollaboratorId = user?.collaboratorId != null ? String(user.collaboratorId) : "";
    const [formValues, setFormValues] = useState(() =>
        buildEmptyFormValues(undefined, "", defaultCollaboratorId, initialType)
    );
    // Una copia di com'era il modulo all'apertura, non una costante: la data di partenza
    // cambia con lo slot del calendario (e con il giorno, se la pagina resta aperta a lungo).
    const [initialFormValues, setInitialFormValues] = useState(formValues);
    // Il contratto scelto da solo (vedi sotto) e quelli che l'utente ha tolto a mano: un contratto
    // tolto non si ripropone, altrimenti "Nessun contratto" tornerebbe subito al contratto.
    const [autoContractId, setAutoContractId] = useState<string | null>(null);
    const [declinedContractIds, setDeclinedContractIds] = useState<readonly string[]>([]);
    // Il contratto scelto da solo non è una modifica dell'utente: aperto il dialogo dalla scheda di un
    // cliente con un contratto, chiudere subito non deve chiedere se buttare le modifiche.
    const isDirty = hasFormChanged(
        formValues.contractId !== "" && formValues.contractId === autoContractId
            ? { ...formValues, contractId: initialFormValues.contractId }
            : formValues,
        initialFormValues
    );
    const [collaborators, setCollaborators] = useState<CollaboratorDto[]>([]);
    const [customerIdByOption, setCustomerIdByOption] = useState<Record<string, number>>({});
    const [isCreateCustomerDialogOpen, setIsCreateCustomerDialogOpen] = useState(false);
    const [isCreateDeviceDialogOpen, setIsCreateDeviceDialogOpen] = useState(false);
    const [errors, setErrors] = useState<FieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    // La verifica del cliente su "Avanti" (vedi `checkCustomerExists`): finché è in corso il
    // pulsante resta occupato, così un secondo tocco non la lancia due volte.
    const [isCheckingCustomer, setIsCheckingCustomer] = useState(false);
    const isStepped = useIsMobile(640);
    const [step, setStep] = useState(0);
    // Il campo da mettere a fuoco quando il passo che lo contiene sarà montato: con un errore in
    // un passo precedente, "Salva" torna lì, e il campo esiste solo dopo il render.
    const pendingFocusRef = useRef<FieldKey | null>(null);
    // I passi dipendono dal tipo: il laboratorio ne ha uno in più. Se il tipo cambia e il passo scelto non
    // esiste più, si resta sull'ultimo che c'è.
    const steps = stepsFor(formValues.type);
    const currentStep = Math.min(step, steps.length - 1);
    const isLastStep = !isStepped || currentStep === steps.length - 1;

    // I contratti collegabili dipendono da cliente, tipo e data: il cliente conta solo se è già stato scelto
    // dai suggerimenti (altrimenti il suo id si risolve solo al salvataggio, e non c'è niente da offrire).
    const selectedCustomerId = customerIdByOption[formValues.customer] ?? null;
    const linkableContracts = useLinkableContracts({
        customerId: selectedCustomerId,
        type: formValues.type,
        date: formValues.interventionDate,
    });
    const { contractId: selectedContractId } = formValues;
    const { isReady: areContractsReady, options: contractOptions, hint: contractHint } = linkableContracts;
    // I dispositivi del cliente scelto; con un solo dispositivo nel contratto scelto lo si propone già
    // (l'utente può toglierlo). Un cliente scritto ma non ancora scelto non ha dispositivi.
    const deviceChoice = useInterventionDeviceChoice({
        values: formValues,
        setValues: setFormValues,
        customerId: selectedCustomerId,
        contractOptions,
        preselectSingle: true,
        resetKey: open,
    });
    const deviceFieldProps = {
        deviceChoices: deviceChoice.choices,
        showDeviceField: true,
        deviceBlockedHint:
            selectedCustomerId == null
                ? "Scegli prima il cliente"
                : deviceChoice.isReady
                  ? undefined
                  : "Caricamento dispositivi…",
        onCreateDevice: () => setIsCreateDeviceDialogOpen(true),
    };
    const isSelectedContractValid =
        selectedContractId === "" ||
        (selectedCustomerId != null &&
            (!areContractsReady || contractOptions.some((contract) => String(contract.id) === selectedContractId)));

    // Un contratto scelto che non è più valido (altro cliente, altro tipo, altra data) si toglie da solo:
    // lasciarlo lì farebbe rifiutare il salvataggio dal server, con un messaggio che non dice perché.
    useEffect(() => {
        if (!isSelectedContractValid) {
            startTransition(() => setFormValues((prev) => applyInterventionPatch(prev, { contractId: "" })));
        }
    }, [isSelectedContractValid]);

    // Con un solo contratto valido lo si sceglie già: lasciato su "Nessun contratto", dimenticarlo
    // voleva dire ore non conteggiate. Con più contratti la scelta resta all'utente.
    const onlyContractId = areContractsReady && contractOptions.length === 1 ? String(contractOptions[0].id) : null;

    // Non si sceglie da solo se l'intervento è già chiuso con pagamento o fattura: collegarlo toglierebbe
    // quei dati, e l'utente deve decidere lui (vedi l'avviso in `InterventionDetailsSection`).
    const keepsPayment = stateHasPayment(formValues.state);

    useEffect(() => {
        if (
            onlyContractId != null &&
            selectedContractId === "" &&
            !keepsPayment &&
            !declinedContractIds.includes(onlyContractId)
        ) {
            startTransition(() => {
                setFormValues((prev) => applyInterventionPatch(prev, { contractId: onlyContractId }));
                setAutoContractId(onlyContractId);
            });
        }
    }, [onlyContractId, selectedContractId, declinedContractIds, keepsPayment]);

    const initialCustomerId = initialCustomer?.id ?? null;
    const initialCustomerOption = initialCustomer ? formatCustomerOption(initialCustomer) : "";

    /** Applica i campi cambiati e toglie l'errore a quelli toccati. */
    const handleChange = (patch: Partial<FormValues>) => {
        if (patch.contractId === "" && formValues.contractId !== "") {
            const declinedContractId = formValues.contractId;
            setDeclinedContractIds((prev) => [...prev, declinedContractId]);
        }

        setFormValues((prev) => applyInterventionPatch(prev, patch));
        setErrors((prev) => {
            const next = { ...prev };
            for (const field of Object.keys(patch)) {
                delete next[field as keyof FieldErrors];
            }
            return next;
        });
    };

    useEffect(() => {
        if (!open) {
            return;
        }

        startTransition(() => {
            setErrors({});
            setStep(0);
            const emptyFormValues = buildEmptyFormValues(
                initialDate,
                initialCustomerOption,
                defaultCollaboratorId,
                initialType
            );
            setFormValues(emptyFormValues);
            setInitialFormValues(emptyFormValues);
            setAutoContractId(null);
            setDeclinedContractIds([]);
            setCustomerIdByOption(initialCustomerId == null ? {} : { [initialCustomerOption]: initialCustomerId });
        });

        const loadCollaborators = async () => {
            try {
                const collaboratorsData = await listCollaborators();
                setCollaborators(collaboratorsData);
            } catch (error) {
                toast.error(getApiErrorMessage(error, "Impossibile caricare i collaboratori"));
            }
        };

        void loadCollaborators();
    }, [open, initialDate, initialType, initialCustomerId, initialCustomerOption, defaultCollaboratorId]);

    const searchCustomers = useCallback(async (query: string, signal: AbortSignal) => {
        const customers = await listCustomers({ pageSize: 8, search: query || undefined, signal });
        const options = customers.items.map((customer) => ({
            id: customer.id,
            label: formatCustomerOption(customer),
        }));

        setCustomerIdByOption((prev) => ({
            ...prev,
            ...Object.fromEntries(options.map((item) => [item.label, item.id])),
        }));

        return options.map((item) => item.label);
    }, []);

    useEffect(() => {
        if (pendingFocusRef.current) {
            document.getElementById(pendingFocusRef.current)?.focus();
            pendingFocusRef.current = null;
        }
    }, [step]);

    const focusField = (field: FieldKey) => {
        const fieldStep = stepOfField(steps, field);

        if (isStepped && fieldStep !== -1 && fieldStep !== currentStep) {
            pendingFocusRef.current = field;
            setStep(fieldStep);
            return;
        }

        document.getElementById(field)?.focus();
    };

    /**
     * Su telefono il cliente sta nel primo passo e "Salva" arriva tre passi dopo: un nome
     * inesistente si scopriva solo lì. "Avanti" lo verifica subito, come nel nuovo report (vedi
     * `checkCustomerExists` in `createReportDialog.tsx`): l'id dei suggerimenti se c'è, altrimenti
     * la stessa ricerca sul server del salvataggio, tenendo l'id trovato. Restituisce il messaggio
     * d'errore, o `undefined` se il cliente esiste.
     */
    const checkCustomerExists = async (): Promise<string | undefined> => {
        const rawValue = formValues.customer;

        if (customerIdByOption[rawValue] != null) {
            return undefined;
        }

        setIsCheckingCustomer(true);
        try {
            const customer = await findCustomerByText(rawValue);

            if (!customer) {
                return "Seleziona un cliente esistente o creane uno nuovo.";
            }

            setCustomerIdByOption((prev) => ({ ...prev, [rawValue]: customer.id }));
            return undefined;
        } catch (error) {
            return getApiErrorMessage(error, "Impossibile verificare il cliente");
        } finally {
            setIsCheckingCustomer(false);
        }
    };

    const handleConfirm = async () => {
        if (isSubmitting || isCheckingCustomer) {
            return;
        }

        // Tutti gli errori in un colpo solo, ciascuno accanto al proprio campo: prima ogni
        // controllo usciva dalla funzione con un toast, quindi su un form da dieci campi si
        // scopriva un problema per salvataggio, e il messaggio non diceva dove fosse.
        const nextErrors: FieldErrors = validateInterventionForm(formValues);

        if (formValues.customer.trim() === "") {
            nextErrors.customer = "Seleziona un cliente";
        }

        // A metà del percorso a passi si controllano solo i campi del passo visibile: segnalare
        // come sbagliato un campo che non si è ancora visto non servirebbe a niente.
        if (!isLastStep) {
            const stepErrors: FieldErrors = {};

            for (const field of steps[currentStep].fields) {
                stepErrors[field] = nextErrors[field];
            }

            // Il cliente compilato va anche verificato: solo a telefono, perché su desktop
            // "Salva" è accanto al campo e la verifica la fa già il salvataggio.
            if (steps[currentStep].fields.includes("customer") && !stepErrors.customer) {
                stepErrors.customer = await checkCustomerExists();
            }

            if (reportFieldErrors(stepErrors, fieldOrder, setErrors, focusField)) {
                return;
            }

            setStep(currentStep + 1);
            return;
        }

        if (reportFieldErrors(nextErrors, fieldOrder, setErrors, focusField)) {
            return;
        }

        try {
            setIsSubmitting(true);
            await onSubmit({
                ...toInterventionSubmitFields(formValues),
                customer: formValues.customer,
                customerId: customerIdByOption[formValues.customer] ?? null,
            });
            // Niente avviso di successo qui: lo dà chi ha creato, che conosce il numero
            // assegnato e offre di aprire o stampare (vedi `showCreatedToast`).
            onOpenChange(false);
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile salvare l'intervento"));
        } finally {
            setIsSubmitting(false);
        }
    };

    // Il laboratorio su desktop ha un suo layout (vedi sotto): tutto in vista senza scorrere.
    const isLabDesktop = !isStepped && isLabIntervention(formValues.type);

    const anagraficaSection = (
        // Nel laboratorio anche tipo e data stanno qui: un riquadro in meno (titolo e margini) e il
        // modulo entra a 1280×800 senza scorrere.
        <FormSection title={isLabDesktop ? "Anagrafica e intervento" : "Anagrafica"}>
            {/* Nel laboratorio cliente e collaboratore su una riga, il cliente largo il doppio:
                il suo testo (nome e telefono) è il più lungo. */}
            <div className={cn("grid items-start gap-3", isLabDesktop && "lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]")}>
                {/* `gap-1` fra etichetta e campo, come il collaboratore accanto e
                        tutti i campi dei dialoghi: senza, il campo del cliente stava
                        4px più in alto di quello del collaboratore sulla stessa riga. */}
                <FormField
                    labelSize="sm"
                    id="customer"
                    label="Cliente"
                    className="gap-1"
                    required
                    error={errors.customer}
                >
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

                <InterventionCollaboratorField
                    values={formValues}
                    errors={errors}
                    onChange={handleChange}
                    collaborators={collaborators}
                />
            </div>
            {isLabDesktop ? (
                <InterventionDetailsSection
                    values={formValues}
                    errors={errors}
                    onChange={handleChange}
                    withoutProgress
                    withoutTexts
                    withoutSection
                    contractOptions={contractOptions}
                    contractHint={contractHint}
                    {...deviceFieldProps}
                />
            ) : null}
        </FormSection>
    );

    // Le sezioni del laboratorio (accettazione e tecnico esterno; l'avanzamento sta nella colonna dello stato).
    const labSections = isLabIntervention(formValues.type) ? (
        <>
            <InterventionLabAcceptanceSection values={formValues} errors={errors} onChange={handleChange} />
            {isStepped ? <InterventionLabProgressTintedSection values={formValues} onChange={handleChange} /> : null}
            <InterventionLabTechnicianSection values={formValues} errors={errors} onChange={handleChange} />
        </>
    ) : null;

    return (
        <>
            <CustomDialog
                open={open}
                onOpenChange={onOpenChange}
                isDirty={isDirty}
                title="Nuovo intervento"
                // Sotto `sm`, dove si procede a passi, il dialogo è ancorato in alto e ha
                // un'altezza fissa: quella del passo più alto (44rem), o lo schermo meno 1rem per
                // lato sui telefoni più bassi. Con l'altezza data dal contenuto ogni passo era alto
                // diversamente (284–516px di campi) e "Avanti" cambiava posto fra un tocco e
                // l'altro; così i campi scorrono dentro e i pulsanti restano fermi in fondo.
                contentClassName="max-sm:top-4 max-sm:h-[min(44rem,calc(100dvh-2rem))] max-sm:translate-y-0 sm:max-w-2xl lg:max-w-6xl xl:max-w-7xl"
                confirmLabel={
                    isLastStep
                        ? isSubmitting
                            ? "Salvataggio..."
                            : "Salva"
                        : isCheckingCustomer
                          ? "Verifica..."
                          : "Avanti"
                }
                confirmIcon={isLastStep ? Save : undefined}
                cancelLabel={isStepped && currentStep > 0 ? "Indietro" : "Annulla"}
                onCancel={() => (isStepped && currentStep > 0 ? setStep(currentStep - 1) : onOpenChange(false))}
                onConfirm={() => void handleConfirm()}
                cancelDisabled={isSubmitting || isCheckingCustomer}
                confirmDisabled={isSubmitting || isCheckingCustomer}
                content={
                    <div className="grid content-start gap-4 max-sm:min-h-0 max-sm:flex-1">
                        {isStepped ? (
                            <StepProgress steps={steps.map((item) => item.title)} current={currentStep} />
                        ) : null}

                        {isStepped ? (
                            <>
                                {currentStep === 0 ? anagraficaSection : null}
                                {currentStep === 1 ? (
                                    <InterventionDetailsSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                        contractOptions={contractOptions}
                                        contractHint={contractHint}
                                        {...deviceFieldProps}
                                    />
                                ) : null}
                                {currentStep === 2 ? labSections : null}
                            </>
                        ) : isLabDesktop ? (
                            // Il laboratorio: a sinistra, dall'alto in basso, ciò che si compila al banco
                            // (cliente, tipo e data nello stesso riquadro, accettazione) e in fondo note e assistenza effettuata,
                            // che alla consegna di solito restano vuote; a destra, più stretta, stato con
                            // pagamento e avanzamento, poi il tecnico esterno. Lo stato a pillole e le
                            // note in fondo fanno stare il modulo a 1280×800 senza scorrere.
                            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
                                <div className="grid gap-3">
                                    {anagraficaSection}
                                    <InterventionLabAcceptanceSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                    />
                                    <InterventionTextsSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                    />
                                </div>
                                <div className="grid gap-3">
                                    <InterventionProgressSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                        compact
                                    >
                                        <InterventionLabProgressInlineFields
                                            values={formValues}
                                            onChange={handleChange}
                                        />
                                    </InterventionProgressSection>
                                    <InterventionLabTechnicianSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                    />
                                </div>
                            </div>
                        ) : (
                            // Da lg in su due colonne, come la modifica del report: a sinistra i dati del
                            // lavoro, a destra stato e pagamento (vedi `InterventionProgressSection`).
                            // Sotto lg il riquadro va sotto, a tutta larghezza.
                            // `gap-3` fra i riquadri, come in modifica: con `gap-4` il modulo superava lo schermo.
                            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                                <div className="grid gap-3">
                                    {anagraficaSection}
                                    <InterventionDetailsSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                        withoutProgress
                                        contractOptions={contractOptions}
                                        contractHint={contractHint}
                                        {...deviceFieldProps}
                                    />
                                    {labSections}
                                </div>
                                <div className="grid gap-3">
                                    <InterventionProgressSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                    />
                                    {isLabIntervention(formValues.type) ? (
                                        <InterventionLabProgressTintedSection
                                            values={formValues}
                                            onChange={handleChange}
                                        />
                                    ) : null}
                                </div>
                            </div>
                        )}
                    </div>
                }
            />

            <CreateCustomerDialog
                open={isCreateCustomerDialogOpen}
                onOpenChange={setIsCreateCustomerDialogOpen}
                onSubmit={async (values) => {
                    const createdCustomer = await createCustomer(toCustomerPayload(values));

                    const customerOption = formatCustomerOption(createdCustomer);
                    setCustomerIdByOption((prev) => ({ ...prev, [customerOption]: createdCustomer.id }));
                    handleChange({ customer: customerOption });
                }}
            />

            {/* Il dispositivo appena creato è del cliente scelto, ed è già selezionato. */}
            <CreateCustomerDeviceDialog
                open={isCreateDeviceDialogOpen}
                onOpenChange={setIsCreateDeviceDialogOpen}
                labelSize="sm"
                customerName={formValues.customer}
                onSubmit={async (values) => {
                    if (selectedCustomerId == null) {
                        return;
                    }

                    deviceChoice.addDevice(await createCustomerDevice({ ...values, customerId: selectedCustomerId }));
                }}
            />
        </>
    );
};

export default CreateInterventionDialog;
