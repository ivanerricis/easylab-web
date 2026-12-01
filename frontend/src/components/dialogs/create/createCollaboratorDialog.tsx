import CustomDialog from "@/components/dialogs/customDialog";
import FormField from "@/components/form-field";
import { fieldProps, hasFormChanged, reportFieldErrors } from "@/lib/formField";
import { Input } from "@/components/ui/input";
import { getApiErrorMessage } from "@/lib/api";
import { phoneNumberError } from "@/lib/phone";
import type { CollaboratorDto } from "@/types/dtos";
import { startTransition, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";

/** I valori che questo dialogo consegna a chi lo apre. */
export type CollaboratorSubmitValues = {
    firstName: string;
    lastName: string;
    phoneNumber: string;
};

type CollaboratorDialogMode = "create" | "edit";

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (values: CollaboratorSubmitValues) => Promise<void> | void;
    mode?: CollaboratorDialogMode;
    initialValues?: CollaboratorDto | null;
};

type FieldErrors = Partial<Record<"firstName" | "phoneNumber", string>>;

/** L'ordine in cui i campi stanno nel dialogo: decide su quale si posa il focus. */
const fieldOrder = ["firstName", "phoneNumber"] as const;

const CreateCollaboratorDialog = ({ open, onOpenChange, onSubmit, mode = "create", initialValues = null }: Props) => {
    const [formValues, setFormValues] = useState({
        firstName: "",
        lastName: "",
        phoneNumber: "",
    });
    const [errors, setErrors] = useState<FieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);

    const initialFormValues = useMemo(
        () => ({
            firstName: initialValues?.firstName ?? "",
            lastName: initialValues?.lastName ?? "",
            phoneNumber: initialValues?.phoneNumber ?? "",
        }),
        [initialValues]
    );
    const isDirty = hasFormChanged(formValues, initialFormValues);

    useEffect(() => {
        if (open) {
            startTransition(() => {
                setFormValues(initialFormValues);
                setErrors({});
            });
        }
    }, [open, initialFormValues]);

    const handleConfirm = async () => {
        const nextErrors: FieldErrors = {};

        if (formValues.firstName.trim() === "") {
            nextErrors.firstName = "Il nome non può essere vuoto";
        }

        // Facoltativo: vuoto va bene, ma se è compilato deve essere un numero valido.
        nextErrors.phoneNumber = phoneNumberError(formValues.phoneNumber);

        if (reportFieldErrors(nextErrors, fieldOrder, setErrors)) {
            return;
        }

        if (isSubmitting) {
            return;
        }

        try {
            setIsSubmitting(true);
            await onSubmit(formValues);
            onOpenChange(false);
            toast.success(
                mode === "edit" ? "Collaboratore aggiornato con successo" : "Collaboratore creato con successo"
            );
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile salvare i dati"));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <CustomDialog
            open={open}
            onOpenChange={onOpenChange}
            isDirty={isDirty}
            title={mode === "edit" ? "Modifica collaboratore" : "Nuovo collaboratore"}
            description={
                mode === "edit"
                    ? "Aggiorna i dati del collaboratore e conferma per salvare."
                    : "Inserisci i dati del collaboratore e conferma per salvare."
            }
            confirmLabel={isSubmitting ? "Salvataggio..." : "Salva"}
            confirmIcon={Save}
            cancelLabel="Annulla"
            onCancel={() => onOpenChange(false)}
            onConfirm={() => void handleConfirm()}
            cancelDisabled={isSubmitting}
            confirmDisabled={isSubmitting}
            content={
                <div className="grid gap-4 pb-2">
                    <FormField id="firstName" label="Nome" required error={errors.firstName}>
                        <Input
                            {...fieldProps("firstName", { error: errors.firstName, required: true })}
                            // I dati di un'altra persona: il completamento automatico del browser
                            // proporrebbe qui il nome di chi sta al computer, non quello del
                            // collaboratore che si sta inserendo.
                            autoComplete="off"
                            placeholder="Es. Luca"
                            value={formValues.firstName}
                            onChange={(event) => {
                                setFormValues((prev) => ({ ...prev, firstName: event.target.value }));
                                setErrors((prev) => ({ ...prev, firstName: undefined }));
                            }}
                        />
                    </FormField>
                    <FormField id="lastName" label="Cognome">
                        <Input
                            {...fieldProps("lastName")}
                            autoComplete="off"
                            placeholder="Es. Neri"
                            value={formValues.lastName}
                            onChange={(event) => setFormValues((prev) => ({ ...prev, lastName: event.target.value }))}
                        />
                    </FormField>
                    <FormField id="phoneNumber" label="Telefono" error={errors.phoneNumber}>
                        <Input
                            {...fieldProps("phoneNumber", { error: errors.phoneNumber })}
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            placeholder="Es. 333 1234567"
                            value={formValues.phoneNumber}
                            onChange={(event) => {
                                setFormValues((prev) => ({ ...prev, phoneNumber: event.target.value }));
                                setErrors((prev) => ({ ...prev, phoneNumber: undefined }));
                            }}
                        />
                    </FormField>
                </div>
            }
        />
    );
};

export default CreateCollaboratorDialog;
