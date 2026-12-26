import CustomDialog from "@/components/dialogs/customDialog";
import type { EditInterventionSubmitValues } from "@/components/dialogs/edit/editInterventionDialog";
import {
    InterventionCollaboratorField,
    InterventionDescriptionField,
    InterventionProblemField,
    InterventionTimeFields,
} from "@/components/dialogs/intervention-form-fields";
import SettlementStatePanel from "@/components/dialogs/settlement-fields";
import { getApiErrorMessage, getIntervention, listCollaborators } from "@/lib/api";
import { hasFormChanged, reportFieldErrors } from "@/lib/formField";
import {
    applyInterventionPatch,
    interventionFieldOrder,
    interventionToFormState,
    isInterventionClosed,
    isLabIntervention,
    submitInterventionUpdate,
    toInterventionSubmitFields,
    validateInterventionForm,
    type InterventionFieldErrors,
    type InterventionFormState,
} from "@/lib/interventionForm";
import { interventionStateLabels, interventionStatesFor } from "@/lib/interventionStates";
import { isAssistanceInterventionType } from "@/lib/interventions";
import type { CollaboratorDto } from "@/types/dtos";
import { Check } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { toast } from "sonner";

type InterventionStatusSheetProps = {
    open: boolean;
    interventionId: number | null;
    /** Finché l'intervento non è arrivato; poi vale il suo. */
    customerName: string;
    onOpenChange: (open: boolean) => void;
    onSaved: () => Promise<unknown> | void;
};

/** Il dialogo comune, appoggiato in basso e largo quanto lo schermo. */
const bottomSheetClassName =
    "top-auto bottom-0 left-0 max-h-[92dvh] w-full max-w-none translate-x-0 translate-y-0 rounded-t-3xl rounded-b-none border-x-0! border-b-0! pb-[calc(1rem+env(safe-area-inset-bottom))]";

/** I campi che questo pannello sa mostrare: gli altri si correggono da «Modifica». */
const sheetFields = new Set<string>([
    "collaboratorId",
    "startTime",
    "endTime",
    "problem",
    "description",
    "paymentMethod",
    "price",
    "invoiceNumber",
    "invoiceDate",
]);

type Loaded = {
    id: number;
    customerName: string | null;
    saved: InterventionFormState;
    collaborators: CollaboratorDto[];
};

/** Quello che serve per chiudere e che l'intervento salvato non ha ancora. */
const missingToClose = (saved: InterventionFormState) => ({
    collaborator: saved.collaboratorId === "",
    times:
        isAssistanceInterventionType(saved.type) &&
        !isLabIntervention(saved.type) &&
        (saved.startTime === "" || saved.endTime === ""),
    description: saved.description.trim() === "",
});

/**
 * «Chiudi intervento» e «Cambia stato» dal telefono, senza aprire la modifica intera: lo stato con i suoi campi
 * e, se l'intervento non li ha ancora, quelli che servono a chiuderlo (orari, assistenza effettuata, collaboratore).
 *
 * Le regole e il salvataggio sono quelli della modifica (`lib/interventionForm`): stessi controlli, e al server
 * vanno solo i campi cambiati. L'intervento si rilegge all'apertura: la riga dell'elenco può essere vecchia e
 * non ha tutti i campi.
 */
const InterventionStatusSheet = ({
    open,
    interventionId,
    customerName,
    onOpenChange,
    onSaved,
}: InterventionStatusSheetProps) => {
    const [loaded, setLoaded] = useState<Loaded | null>(null);
    const [values, setValues] = useState<InterventionFormState | null>(null);
    const [errors, setErrors] = useState<InterventionFieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [wasOpen, setWasOpen] = useState(open);

    // Si riparte da zero all'apertura e non alla chiusura: svuotato mentre esce, il pannello si afflosciava
    // su «Caricamento…» durante l'animazione.
    if (open !== wasOpen) {
        setWasOpen(open);

        if (open) {
            setLoaded(null);
            setValues(null);
        }
    }

    const handleLoadError = useEffectEvent((error: unknown) => {
        toast.error(getApiErrorMessage(error, "Impossibile caricare i dati dell'intervento"));
        onOpenChange(false);
    });

    useEffect(() => {
        if (!open || interventionId === null) {
            return;
        }

        // Una risposta arrivata dopo la chiusura, o per un altro intervento, non si applica.
        let cancelled = false;

        Promise.all([getIntervention(interventionId), listCollaborators()])
            .then(([intervention, collaborators]) => {
                if (!cancelled) {
                    const saved = interventionToFormState(intervention);
                    setLoaded({ id: intervention.id, customerName: intervention.customerName, saved, collaborators });
                    setValues(saved);
                    setErrors({});
                }
            })
            .catch((error: unknown) => {
                if (!cancelled) {
                    handleLoadError(error);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [open, interventionId]);

    const handleChange = (patch: Partial<InterventionFormState>) => {
        setValues((prev) => (prev ? applyInterventionPatch(prev, patch) : prev));
        setErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([field]) => !Object.hasOwn(patch, field))));
    };

    const handleConfirm = async () => {
        if (!loaded || !values || isSubmitting) {
            return;
        }

        const nextErrors = validateInterventionForm(values);

        // Un dato che qui non si vede (un vecchio lavoro in laboratorio senza dispositivo, per esempio): il focus non
        // avrebbe dove andare, quindi si dice cosa manca e dove scriverlo.
        const hiddenError = Object.entries(nextErrors).find(([field]) => !sheetFields.has(field))?.[1];

        if (hiddenError) {
            toast.error(`${hiddenError}. Completa l'intervento da Modifica.`);
        }

        if (
            reportFieldErrors(nextErrors, interventionFieldOrder, setErrors, (field) =>
                // Il campo può comparire solo adesso, con il suo errore.
                requestAnimationFrame(() => document.getElementById(field)?.focus())
            )
        ) {
            return;
        }

        try {
            setIsSubmitting(true);
            const fields = toInterventionSubmitFields(values);
            await submitInterventionUpdate({
                interventionId: loaded.id,
                ...fields,
                // Assenti = invariati, come nella modifica: il server non li ricontrolla.
                contractId: undefined,
                customerDeviceId: undefined,
                saved: toInterventionSubmitFields(loaded.saved),
            } satisfies EditInterventionSubmitValues);
            toast.success(`Intervento #${loaded.id}: ${interventionStateLabels[values.state]}`);
            onOpenChange(false);
            void onSaved();
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile aggiornare l'intervento"));
        } finally {
            setIsSubmitting(false);
        }
    };

    const missing = loaded ? missingToClose(loaded.saved) : null;
    const isClosing = values !== null && isInterventionClosed(values.state);
    const fieldProps = values ? { values, errors, onChange: handleChange } : null;

    return (
        <CustomDialog
            open={open}
            onOpenChange={onOpenChange}
            isDirty={loaded !== null && values !== null && hasFormChanged(values, loaded.saved)}
            title="Cambia stato"
            description={`#${loaded?.id ?? interventionId} · ${loaded?.customerName ?? customerName}`}
            contentClassName={bottomSheetClassName}
            confirmLabel={isSubmitting ? "Salvataggio..." : "Salva"}
            confirmIcon={Check}
            onCancel={() => onOpenChange(false)}
            onConfirm={() => void handleConfirm()}
            cancelDisabled={isSubmitting}
            confirmDisabled={isSubmitting || values === null}
            content={
                fieldProps && missing && loaded ? (
                    <div className="grid gap-4">
                        <SettlementStatePanel
                            {...fieldProps}
                            priceLabel="Prezzo"
                            priceMode={isLabIntervention(fieldProps.values.type) ? "always" : "payment"}
                            states={interventionStatesFor(fieldProps.values.contractId !== "")}
                            // Senza lo spazio riservato del dialogo grande: qui il pannello cresce verso l'alto.
                            className="min-h-0"
                        />
                        {(isClosing && missing.collaborator) || errors.collaboratorId ? (
                            <InterventionCollaboratorField {...fieldProps} collaborators={loaded.collaborators} />
                        ) : null}
                        {(isClosing && missing.times) || errors.startTime || errors.endTime ? (
                            <InterventionTimeFields {...fieldProps} />
                        ) : null}
                        {errors.problem ? <InterventionProblemField {...fieldProps} /> : null}
                        {(isClosing && missing.description) || errors.description ? (
                            <InterventionDescriptionField {...fieldProps} compact />
                        ) : null}
                    </div>
                ) : (
                    <p className="py-10 text-center text-muted-foreground">Caricamento…</p>
                )
            }
        />
    );
};

export default InterventionStatusSheet;
