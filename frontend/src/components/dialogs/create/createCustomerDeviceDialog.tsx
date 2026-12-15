import CustomDialog, { wideFormDialogClassName } from "@/components/dialogs/customDialog";
import DatePickerField from "@/components/date-picker-field";
import FormField from "@/components/form-field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import InputWithAdd from "@/components/inputWithAdd";
import { getApiErrorMessage, listCustomers } from "@/lib/api";
import { resolveCustomerId } from "@/lib/customerLookup";
import { formatCustomerOption } from "@/lib/customers";
import { customerDeviceTypeOptions } from "@/lib/customerDevices";
import { fieldErrorAria, fieldProps } from "@/lib/formField";
import type { CustomerDeviceDto, CustomerDeviceType } from "@/types/dtos";
import { Save } from "lucide-react";
import { startTransition, useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

/**
 * I valori che questo dialogo consegna a chi lo apre: il cliente lo sa chi apre il dialogo, tranne
 * con `askCustomer` (la pagina «Dispositivi»), dove lo sceglie l'utente e arriva in `customerId`.
 */
export type CustomerDeviceSubmitValues = {
    customerId?: number;
    type: CustomerDeviceType;
    name: string;
    serialNumber: string | null;
    model: string | null;
    installDate: string | null;
    note: string | null;
};

type FormState = {
    type: CustomerDeviceType | "";
    name: string;
    serialNumber: string;
    model: string;
    /** `AAAA-MM-GG` o vuota. */
    installDate: string;
    note: string;
    /** Solo con `askCustomer`: il testo della casella cliente. */
    customer: string;
};

type FieldErrors = Partial<Record<"type" | "name" | "customer", string>>;

const emptyForm: FormState = {
    type: "",
    name: "",
    serialNumber: "",
    model: "",
    installDate: "",
    note: "",
    customer: "",
};

const toFormState = (device: CustomerDeviceDto | null): FormState =>
    device
        ? {
              type: device.type,
              name: device.name,
              serialNumber: device.serialNumber ?? "",
              model: device.model ?? "",
              installDate: device.installDate ?? "",
              note: device.note ?? "",
              customer: "",
          }
        : emptyForm;

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Può restituire il dispositivo salvato, per chi lo vuole subito (il dialogo del contratto lo seleziona). */
    onSubmit: (values: CustomerDeviceSubmitValues) => Promise<unknown> | void;
    mode?: "create" | "edit";
    initialValues?: CustomerDeviceDto | null;
    /** Il nome del cliente a cui appartiene il dispositivo, mostrato in descrizione: non si sceglie qui. */
    customerName?: string;
    /**
     * Mostra il campo «Cliente» (ricerca fra i clienti, obbligatorio) invece di conoscere già il
     * cliente: per «Nuovo dispositivo» dalla pagina con i dispositivi di tutti i clienti.
     */
    askCustomer?: boolean;
    /**
     * Le etichette piccole del dialogo da cui si apre: dall'intervento (che le ha piccole per stare in
     * una schermata) quelle grandi stonavano, con i due dialoghi uno sopra l'altro.
     */
    labelSize?: "lg" | "sm";
};

/**
 * Crea o modifica un dispositivo del cliente. Di norma il cliente non è un campo: si apre dalla sua
 * scheda o dal modulo del contratto, che lo conoscono già. Con `askCustomer` lo si sceglie qui.
 */
const CreateCustomerDeviceDialog = ({
    open,
    onOpenChange,
    onSubmit,
    mode = "create",
    initialValues = null,
    customerName,
    askCustomer = false,
    labelSize = "lg",
}: Props) => {
    const [form, setForm] = useState<FormState>(toFormState(initialValues));
    const [errors, setErrors] = useState<FieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    // Il testo della casella cliente -> id, riempito dai suggerimenti (stesso schema del dialogo contratto).
    const [customerIdByOption, setCustomerIdByOption] = useState<Record<string, number>>({});
    const initialForm = toFormState(initialValues);
    const fieldLayout = labelSize === "sm" ? { labelSize, className: "gap-1" } : {};
    const isDirty = (Object.keys(form) as (keyof FormState)[]).some((key) => form[key] !== initialForm[key]);

    useEffect(() => {
        if (open) {
            startTransition(() => {
                setForm(toFormState(initialValues));
                setErrors({});
            });
        }
    }, [open, initialValues]);

    const searchCustomers = useCallback(async (query: string, signal: AbortSignal) => {
        const customers = await listCustomers({ pageSize: 8, search: query || undefined, signal });
        const options = customers.items.map((customer) => ({ id: customer.id, label: formatCustomerOption(customer) }));

        setCustomerIdByOption((previous) => ({
            ...previous,
            ...Object.fromEntries(options.map((item) => [item.label, item.id])),
        }));

        return options.map((item) => item.label);
    }, []);

    const update = (patch: Partial<FormState>) => {
        setForm((previous) => ({ ...previous, ...patch }));
        setErrors((previous) => {
            const next = { ...previous };
            for (const key of Object.keys(patch) as (keyof FormState)[]) {
                delete next[key as keyof FieldErrors];
            }
            return next;
        });
    };

    const handleConfirm = async () => {
        const nextErrors: FieldErrors = {};

        if (form.name.trim() === "") {
            nextErrors.name = "Il nome del dispositivo non può essere vuoto";
        }

        if (form.type === "") {
            nextErrors.type = "Seleziona il tipo di dispositivo";
        }

        if (askCustomer && form.customer.trim() === "") {
            nextErrors.customer = "Seleziona il cliente";
        }

        setErrors(nextErrors);

        const firstInvalid = (["customer", "name", "type"] as const).find((key) => nextErrors[key]);

        if (firstInvalid || form.type === "") {
            if (firstInvalid) {
                document.getElementById(`device-${firstInvalid}`)?.focus();
            }
            return;
        }

        if (isSubmitting) {
            return;
        }

        try {
            setIsSubmitting(true);
            const customerId = askCustomer
                ? await resolveCustomerId(customerIdByOption[form.customer] ?? null, form.customer)
                : undefined;

            await onSubmit({
                ...(customerId != null ? { customerId } : {}),
                type: form.type,
                name: form.name.trim(),
                serialNumber: form.serialNumber.trim().toUpperCase() || null,
                model: form.model.trim() || null,
                installDate: form.installDate || null,
                note: form.note.trim() || null,
            });
            onOpenChange(false);
            toast.success(mode === "edit" ? "Dispositivo aggiornato con successo" : "Dispositivo creato con successo");
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile salvare i dati"));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <CustomDialog
            open={open}
            contentClassName={wideFormDialogClassName}
            onOpenChange={onOpenChange}
            isDirty={isDirty}
            title={mode === "edit" ? "Modifica dispositivo" : "Nuovo dispositivo"}
            description={customerName ? `Dispositivo di ${customerName}` : undefined}
            confirmLabel={isSubmitting ? "Salvataggio..." : "Salva"}
            confirmIcon={Save}
            cancelLabel="Annulla"
            onCancel={() => onOpenChange(false)}
            onConfirm={() => void handleConfirm()}
            cancelDisabled={isSubmitting}
            confirmDisabled={isSubmitting}
            content={
                <div className={labelSize === "sm" ? "grid gap-3" : "grid gap-4"}>
                    {askCustomer ? (
                        <FormField
                            id="device-customer"
                            label="Cliente"
                            required
                            error={errors.customer}
                            {...fieldLayout}
                        >
                            <InputWithAdd
                                id="device-customer"
                                {...fieldErrorAria("device-customer", errors.customer)}
                                placeholder="Cerca il cliente"
                                value={form.customer}
                                onSearch={searchCustomers}
                                isSelectedOption={customerIdByOption[form.customer] != null}
                                onChange={(customer) => update({ customer })}
                                required
                            />
                        </FormField>
                    ) : null}

                    <FormField id="device-name" label="Nome" required error={errors.name} {...fieldLayout}>
                        <Input
                            {...fieldProps("device-name", { error: errors.name, required: true })}
                            placeholder="Es. Server ufficio"
                            maxLength={255}
                            value={form.name}
                            onChange={(event) => update({ name: event.target.value })}
                        />
                    </FormField>

                    <FormField id="device-type" label="Tipo" required error={errors.type} {...fieldLayout}>
                        <Select
                            value={form.type}
                            onValueChange={(value) => update({ type: value as CustomerDeviceType })}
                        >
                            <SelectTrigger
                                id="device-type"
                                {...fieldErrorAria("device-type", errors.type)}
                                className="w-full"
                            >
                                <SelectValue placeholder="Seleziona il tipo" />
                            </SelectTrigger>
                            <SelectContent>
                                {customerDeviceTypeOptions.map((option) => (
                                    <SelectItem key={option.value} value={option.value}>
                                        {option.label}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </FormField>

                    <FormField id="device-serialNumber" label="Numero di serie" {...fieldLayout}>
                        <Input
                            {...fieldProps("device-serialNumber")}
                            placeholder="es. PF3XK2Y9"
                            maxLength={255}
                            // I numeri di serie si scrivono in maiuscolo: lo si fa mentre si digita, così
                            // quello salvato è uguale a quello stampato sull'etichetta del dispositivo.
                            autoCapitalize="characters"
                            autoCorrect="off"
                            spellCheck={false}
                            value={form.serialNumber}
                            onChange={(event) => {
                                const input = event.target;
                                const caret = input.selectionStart;
                                update({ serialNumber: input.value.toUpperCase() });
                                // Riscrivere il valore (anche solo in maiuscolo) sposta il cursore in fondo:
                                // lo si rimette dov'era, altrimenti correggere un carattere in mezzo è
                                // impossibile.
                                if (caret !== null) {
                                    requestAnimationFrame(() => input.setSelectionRange(caret, caret));
                                }
                            }}
                        />
                    </FormField>

                    <FormField id="device-model" label="Marca e modello" {...fieldLayout}>
                        <Input
                            {...fieldProps("device-model")}
                            placeholder="es. Lenovo ThinkPad T14"
                            maxLength={255}
                            value={form.model}
                            onChange={(event) => update({ model: event.target.value })}
                        />
                    </FormField>

                    <FormField id="device-installDate" label="Data di installazione" {...fieldLayout}>
                        <DatePickerField
                            id="device-installDate"
                            value={form.installDate}
                            onValueChange={(installDate) => update({ installDate })}
                            clearable
                        />
                    </FormField>

                    <FormField id="device-note" label="Note" {...fieldLayout}>
                        <Textarea
                            {...fieldProps("device-note")}
                            maxLength={4000}
                            value={form.note}
                            onChange={(event) => update({ note: event.target.value })}
                        />
                    </FormField>
                </div>
            }
        />
    );
};

export default CreateCustomerDeviceDialog;
