import CustomDialog from "@/components/dialogs/customDialog";
import {
    InterventionCollaboratorField,
    InterventionDetailsSection,
    InterventionProgressSection,
} from "@/components/dialogs/intervention-form-fields";
import {
    InterventionLabAcceptanceSection,
    InterventionLabProgressTintedSection,
    InterventionLabTechnicianSection,
} from "@/components/dialogs/intervention-lab-fields";
import FormField from "@/components/form-field";
import FormSection from "@/components/dialogs/form-section";
import { hasFormChanged, reportFieldErrors } from "@/lib/formField";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { createCustomerDevice, getApiErrorMessage, getIntervention, listCollaborators } from "@/lib/api";
import CreateCustomerDeviceDialog from "@/components/dialogs/create/createCustomerDeviceDialog";
import {
    applyInterventionPatch,
    emptyInterventionFormState,
    interventionToFormState,
    interventionFieldOrder,
    isLabIntervention,
    toInterventionSubmitFields,
    type InterventionSubmitFields,
    validateInterventionForm,
    type InterventionFieldErrors,
    type InterventionFormState,
    type InterventionLabSubmitFields,
} from "@/lib/interventionForm";
import type { CollaboratorDto, InterventionSettlement, InterventionType, PaymentMethod } from "@/types/dtos";
import { useInterventionDeviceChoice } from "@/hooks/useInterventionDeviceChoice";
import { useLinkableContracts } from "@/hooks/useLinkableContracts";
import { startTransition, useEffect, useEffectEvent, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";

export type EditInterventionSubmitValues = {
    interventionId: number;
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
    /** `null` solo per un intervento in laboratorio aperto. */
    collaboratorId: number | null;
    /**
     * Il contratto di assistenza. Assente se non è stato toccato: il PUT è parziale, e un vecchio
     * intervento il cui contratto è scaduto non va ricontrollato dal server a ogni altra modifica.
     * `null` lo scollega.
     */
    contractId?: number | null;
    /** Come `contractId`: assente se non è stato toccato, `null` lo toglie. */
    customerDeviceId?: number | null;
    interventionDate: string | null;
    startTime: string | null;
    endTime: string | null;
    /** Gli stessi campi com'erano all'apertura: si mandano solo quelli cambiati (`submitInterventionUpdate`). */
    saved?: Partial<InterventionSubmitFields>;
} & InterventionLabSubmitFields;

type EditInterventionDialogProps = {
    open: boolean;
    interventionId: number | null;
    customerName: string;
    onOpenChange: (open: boolean) => void;
    onSubmit: (values: EditInterventionSubmitValues) => Promise<void>;
};

const EditInterventionDialog = ({
    open,
    interventionId,
    customerName,
    onOpenChange,
    onSubmit,
}: EditInterventionDialogProps) => {
    const [isLoading, setIsLoading] = useState(false);
    const [errors, setErrors] = useState<InterventionFieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [loadedInterventionId, setLoadedInterventionId] = useState<number | null>(null);
    const [collaborators, setCollaborators] = useState<CollaboratorDto[]>([]);
    // Il cliente non si cambia in modifica: arriva con l'intervento, insieme al contratto già collegato.
    const [customerId, setCustomerId] = useState<number | null>(null);
    const [savedContractId, setSavedContractId] = useState<number | null>(null);

    const [formValues, setFormValues] = useState<InterventionFormState>(() => emptyInterventionFormState(""));

    // I valori come sono arrivati dal server: finché non ci sono (caricamento), il modulo non
    // può essere "modificato", e chiudere non chiede niente.
    const [savedFormValues, setSavedFormValues] = useState<InterventionFormState | null>(null);
    const isDirty =
        loadedInterventionId != null && savedFormValues != null && hasFormChanged(formValues, savedFormValues);

    const {
        isReady: areContractsReady,
        options: contractOptions,
        hint: contractHint,
    } = useLinkableContracts({
        customerId,
        type: formValues.type,
        date: formValues.interventionDate,
        keepContractId: savedContractId,
    });
    const { contractId: selectedContractId } = formValues;
    const deviceChoice = useInterventionDeviceChoice({
        values: formValues,
        setValues: setFormValues,
        customerId,
        contractOptions,
        preselectSingle: false,
        resetKey: open,
    });
    const [isCreateDeviceDialogOpen, setIsCreateDeviceDialogOpen] = useState(false);
    // Come nel dialogo di creazione: un contratto che con il nuovo tipo o la nuova data non vale più si toglie.
    const isSelectedContractValid =
        selectedContractId === "" ||
        !areContractsReady ||
        contractOptions.some((contract) => String(contract.id) === selectedContractId);

    useEffect(() => {
        if (!isSelectedContractValid) {
            startTransition(() => setFormValues((prev) => applyInterventionPatch(prev, { contractId: "" })));
        }
    }, [isSelectedContractValid]);

    /** Applica i campi cambiati e toglie l'errore a quelli toccati. */
    const handleChange = (patch: Partial<InterventionFormState>) => {
        setFormValues((prev) => applyInterventionPatch(prev, patch));
        setErrors((prev) => {
            const next = { ...prev };
            for (const field of Object.keys(patch)) {
                delete next[field as keyof InterventionFieldErrors];
            }
            return next;
        });
    };

    // Letto come evento e non come dipendenza: le pagine passano una freccia scritta al volo,
    // diversa a ogni loro render (es. durante `onSubmit`, quando ricaricano la lista). Con
    // `onOpenChange` fra le dipendenze quel render riavviava il caricamento da capo —
    // intervento già pronto compreso — e il modulo tornava per un istante allo stato di
    // caricamento. Vedi lo stesso uso in `hooks/useListUrlState.ts` e `hooks/usePageShortcut.ts`.
    const notifyOpenChange = useEffectEvent((nextOpen: boolean) => onOpenChange(nextOpen));

    useEffect(() => {
        if (!open || !interventionId) {
            return;
        }

        startTransition(() => {
            setErrors({});
            setLoadedInterventionId(null);
        });

        // Annulla l'applicazione della risposta se l'intervento richiesto cambia (o il dialogo
        // si chiude) prima che arrivi: senza, la risposta di un intervento aperto in precedenza
        // poteva sovrascrivere quella dell'intervento aperto subito dopo.
        let cancelled = false;

        const loadData = async () => {
            setIsLoading(true);
            try {
                const [intervention, collaboratorsData] = await Promise.all([
                    getIntervention(interventionId),
                    listCollaborators(),
                ]);

                if (cancelled) {
                    return;
                }

                setCollaborators(collaboratorsData);
                setCustomerId(intervention.customerId);
                setSavedContractId(intervention.contractId ?? null);
                const loadedFormValues = interventionToFormState(intervention);
                setFormValues(loadedFormValues);
                setSavedFormValues(loadedFormValues);
                setLoadedInterventionId(intervention.id);
            } catch (error) {
                if (cancelled) {
                    return;
                }
                toast.error(getApiErrorMessage(error, "Impossibile caricare i dati dell'intervento"));
                notifyOpenChange(false);
            } finally {
                if (!cancelled) {
                    setIsLoading(false);
                }
            }
        };

        startTransition(() => {
            void loadData();
        });

        return () => {
            cancelled = true;
        };
    }, [open, interventionId]);

    const handleConfirm = async () => {
        if (!interventionId || isSubmitting || isLoading) {
            return;
        }

        // Tutti gli errori in un colpo solo, ciascuno accanto al proprio campo: prima ogni
        // controllo usciva dalla funzione con un toast, che non diceva quale campo correggere.
        const nextErrors = validateInterventionForm(formValues);

        if (reportFieldErrors(nextErrors, interventionFieldOrder, setErrors)) {
            return;
        }

        try {
            setIsSubmitting(true);
            const fields = toInterventionSubmitFields(formValues);
            await onSubmit({
                interventionId,
                ...fields,
                contractId: formValues.contractId === savedFormValues?.contractId ? undefined : fields.contractId,
                // Come il contratto: assente = invariato, così il server non lo ricontrolla.
                customerDeviceId:
                    formValues.customerDeviceId === savedFormValues?.customerDeviceId
                        ? undefined
                        : fields.customerDeviceId,
                saved: savedFormValues ? toInterventionSubmitFields(savedFormValues) : undefined,
            });

            toast.success("Intervento aggiornato con successo");
            onOpenChange(false);
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile aggiornare l'intervento"));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <>
            <CustomDialog
                open={open}
                onOpenChange={onOpenChange}
                isDirty={isDirty}
                title={interventionId ? `Modifica intervento #${interventionId}` : "Modifica intervento"}
                contentClassName="sm:max-w-2xl lg:max-w-6xl xl:max-w-7xl"
                confirmLabel={isSubmitting ? "Salvataggio..." : "Salva"}
                confirmIcon={Save}
                cancelLabel="Annulla"
                onCancel={() => onOpenChange(false)}
                onConfirm={() => void handleConfirm()}
                cancelDisabled={isSubmitting || isLoading}
                confirmDisabled={isSubmitting || isLoading}
                content={
                    // Niente `pb-4` qui: il corpo di `CustomDialog` ha già il suo, e i due si sommavano.
                    <div className="grid gap-4">
                        {isLoading || loadedInterventionId !== interventionId ? (
                            <div className="rounded-md border border-dashed border-primary/20 bg-muted/30 px-4 py-8 text-center text-muted-foreground">
                                Caricamento dati dell'intervento...
                            </div>
                        ) : (
                            // Niente contenitore scorrevole proprio: il corpo di `CustomDialog` scorre già,
                            // e un secondo `max-h` qui dentro lasciava due scroll uno nell'altro (e un
                            // corpo scorrevole di 160-240px oltre il contenuto, per i `<select>` nascosti
                            // di Radix che restavano alla posizione che avevano dentro il contenitore).
                            // Da lg in su due colonne: a sinistra i dati del
                            // lavoro, a destra stato e pagamento; sotto lg si impilano.
                            // `gap-3` fra i riquadri: con `gap-4` il modulo superava lo schermo a 1440×900 con un contratto.
                            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
                                <div className="grid gap-3">
                                    <FormSection title="Anagrafica">
                                        {/*
                                        `items-start` in tutte le griglie di campi: quando un campo
                                        mostra l'errore sotto di sé la riga si allunga, e senza le celle
                                        vicine si stiravano con lei spingendo in giù etichetta e campo.
                                    */}
                                        <div className="grid items-start gap-3">
                                            <FormField
                                                labelSize="sm"
                                                id="customerName"
                                                label="Cliente"
                                                className="gap-1"
                                            >
                                                {/* Il perché del campo spento, al passaggio del mouse. */}
                                                <Select disabled value={customerName}>
                                                    <SelectTrigger
                                                        id="customerName"
                                                        className="w-full"
                                                        title="Il cliente non si cambia dopo la creazione"
                                                    >
                                                        <SelectValue placeholder={customerName} />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value={customerName}>{customerName}</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </FormField>

                                            <InterventionCollaboratorField
                                                values={formValues}
                                                errors={errors}
                                                onChange={handleChange}
                                                collaborators={collaborators}
                                            />
                                        </div>
                                    </FormSection>

                                    <InterventionDetailsSection
                                        values={formValues}
                                        errors={errors}
                                        onChange={handleChange}
                                        withoutProgress
                                        contractOptions={contractOptions}
                                        contractHint={contractHint}
                                        deviceChoices={deviceChoice.choices}
                                        showDeviceField
                                        deviceBlockedHint={
                                            deviceChoice.isReady ? undefined : "Caricamento dispositivi…"
                                        }
                                        onCreateDevice={() => setIsCreateDeviceDialogOpen(true)}
                                    />

                                    {isLabIntervention(formValues.type) ? (
                                        <>
                                            <InterventionLabAcceptanceSection
                                                values={formValues}
                                                errors={errors}
                                                onChange={handleChange}
                                            />
                                            <InterventionLabTechnicianSection
                                                values={formValues}
                                                errors={errors}
                                                onChange={handleChange}
                                            />
                                        </>
                                    ) : null}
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

            {/* Il dispositivo appena creato è del cliente dell'intervento, ed è già selezionato. */}
            <CreateCustomerDeviceDialog
                open={isCreateDeviceDialogOpen}
                onOpenChange={setIsCreateDeviceDialogOpen}
                labelSize="sm"
                customerName={customerName}
                onSubmit={async (values) => {
                    if (customerId == null) {
                        return;
                    }

                    deviceChoice.addDevice(await createCustomerDevice({ ...values, customerId }));
                }}
            />
        </>
    );
};

export default EditInterventionDialog;
