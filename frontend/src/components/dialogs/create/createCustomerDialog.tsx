import CustomDialog from "@/components/dialogs/customDialog";
import FormField from "@/components/form-field";
import { fieldProps, hasFormChanged, reportFieldErrors } from "@/lib/formField";
import { Input } from "@/components/ui/input";
import { getApiErrorMessage } from "@/lib/api";
import { phoneNumberError } from "@/lib/phone";
import { isValidEmail } from "@/lib/utils";
import type { CustomerDto } from "@/types/dtos";
import { startTransition, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Save } from "lucide-react";

/** I valori che questo dialogo consegna a chi lo apre. */
export type CustomerSubmitValues = {
    firstName: string;
    lastName: string;
    phoneNumber: string;
    phoneNumberSecondary: string;
    email: string;
    city: string;
};

type CustomerDialogMode = "create" | "edit";

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSubmit: (values: CustomerSubmitValues) => Promise<void> | void;
    mode?: CustomerDialogMode;
    initialValues?: CustomerDto | null;
};

type FieldErrors = Partial<Record<"firstName" | "phoneNumber" | "phoneNumberSecondary" | "email", string>>;

/** L'ordine in cui i campi stanno nel dialogo: decide su quale si posa il focus. */
const fieldOrder = ["firstName", "phoneNumber", "phoneNumberSecondary", "email"] as const;

const CreateCustomerDialog = ({ open, onOpenChange, onSubmit, mode = "create", initialValues = null }: Props) => {
    const [formValues, setFormValues] = useState({
        firstName: "",
        lastName: "",
        phoneNumber: "",
        phoneNumberSecondary: "",
        email: "",
        city: "",
    });
    const [errors, setErrors] = useState<FieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);

    const initialFormValues = useMemo(
        () => ({
            firstName: initialValues?.firstName ?? "",
            lastName: initialValues?.lastName ?? "",
            phoneNumber: initialValues?.phoneNumber ?? "",
            phoneNumberSecondary: initialValues?.phoneNumberSecondary ?? "",
            email: initialValues?.email ?? "",
            city: initialValues?.city ?? "",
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

        if (formValues.phoneNumber.trim() === "") {
            // Solo il primo telefono è obbligatorio, come già dice l'etichetta "Telefono 1" con
            // l'asterisco: prima il controllo qui era "almeno uno dei due", disallineato da
            // quell'etichetta e dalla regola vera del server (vedi CHANGELOG 2026-09-23).
            nextErrors.phoneNumber = "Il numero di telefono è obbligatorio";
        } else {
            // Anche in modifica: un cliente con un segnaposto come «00000» non si salva finché
            // non ha un numero vero (vedi CHANGELOG 2026-12-01, validazione dei telefoni).
            nextErrors.phoneNumber = phoneNumberError(formValues.phoneNumber);
        }

        const secondaryError = phoneNumberError(formValues.phoneNumberSecondary);

        if (secondaryError) {
            nextErrors.phoneNumberSecondary = secondaryError;
        }

        const email = formValues.email.trim();

        if (email !== "" && !isValidEmail(email)) {
            nextErrors.email = "Indirizzo email non valido";
        }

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
            toast.success(mode === "edit" ? "Cliente aggiornato con successo" : "Cliente creato con successo");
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
            title={mode === "edit" ? "Modifica cliente" : "Nuovo cliente"}
            description={
                mode === "edit"
                    ? "Aggiorna i dati del cliente e conferma per salvare."
                    : "Inserisci i dati del cliente e conferma per salvare."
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
                    <FormField id="firstName" label="Nome o azienda" required error={errors.firstName}>
                        <Input
                            {...fieldProps("firstName", { error: errors.firstName, required: true })}
                            autoComplete="off"
                            placeholder="Es. Mario"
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
                            placeholder="Es. Rossi"
                            value={formValues.lastName}
                            onChange={(event) => setFormValues((prev) => ({ ...prev, lastName: event.target.value }))}
                        />
                    </FormField>
                    <FormField id="phoneNumber" label="Telefono 1" required error={errors.phoneNumber}>
                        <Input
                            {...fieldProps("phoneNumber", { error: errors.phoneNumber, required: true })}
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
                    <FormField id="phoneNumberSecondary" label="Telefono 2" error={errors.phoneNumberSecondary}>
                        <Input
                            {...fieldProps("phoneNumberSecondary", { error: errors.phoneNumberSecondary })}
                            type="tel"
                            inputMode="tel"
                            autoComplete="off"
                            placeholder="Es. 333 9876543"
                            value={formValues.phoneNumberSecondary}
                            onChange={(event) => {
                                setFormValues((prev) => ({ ...prev, phoneNumberSecondary: event.target.value }));
                                setErrors((prev) => ({ ...prev, phoneNumberSecondary: undefined }));
                            }}
                        />
                    </FormField>
                    <FormField id="email" label="Email" error={errors.email}>
                        <Input
                            {...fieldProps("email", { error: errors.email })}
                            type="email"
                            autoComplete="off"
                            placeholder="Es. mario.rossi@email.com"
                            value={formValues.email}
                            onChange={(event) => {
                                setFormValues((prev) => ({ ...prev, email: event.target.value }));
                                setErrors((prev) => ({ ...prev, email: undefined }));
                            }}
                        />
                    </FormField>
                    <FormField id="city" label="Località">
                        <Input
                            {...fieldProps("city")}
                            autoComplete="off"
                            placeholder="Es. Roma"
                            value={formValues.city}
                            onChange={(event) => setFormValues((prev) => ({ ...prev, city: event.target.value }))}
                        />
                    </FormField>
                </div>
            }
        />
    );
};

export default CreateCustomerDialog;
