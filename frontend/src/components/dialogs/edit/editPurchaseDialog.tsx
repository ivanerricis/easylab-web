import CustomDialog, { wideFormDialogClassName } from "@/components/dialogs/customDialog";
import FormField from "@/components/form-field";
import InputWithAdd from "@/components/inputWithAdd";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCustomerLookup } from "@/hooks/useCustomerLookup";
import { getApiErrorMessage, updatePurchase } from "@/lib/api";
import { findCustomerByText } from "@/lib/customerLookup";
import { fieldErrorAria, fieldProps, hasFormChanged } from "@/lib/formField";
import type { PurchaseItemDto } from "@/types/dtos";
import { Save } from "lucide-react";
import { startTransition, useEffect, useState } from "react";
import { toast } from "sonner";

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** La voce da modificare: il dialogo è per la sola modifica, l'aggiunta è la riga veloce della pagina. */
    item: PurchaseItemDto | null;
    /** Chiamato a salvataggio riuscito, per ricaricare la lista. */
    onSaved: () => Promise<unknown> | void;
};

type FormValues = {
    material: string;
    quantity: string;
    customer: string;
    note: string;
};

type FieldErrors = Partial<Record<keyof FormValues, string>>;

const toFormValues = (item: PurchaseItemDto | null): FormValues => ({
    material: item?.material ?? "",
    quantity: String(item?.quantity ?? 1),
    customer: item?.customer ?? "",
    note: item?.note ?? "",
});

/**
 * La modifica di una voce di «Da acquistare»: materiale, quantità, cliente e note. Il cliente si
 * sceglie come negli altri moduli (`InputWithAdd` con la ricerca sul server); lasciarlo vuoto lo
 * toglie dalla voce.
 */
const EditPurchaseDialog = ({ open, onOpenChange, item, onSaved }: Props) => {
    const [values, setValues] = useState<FormValues>(() => toFormValues(item));
    const [initialValues, setInitialValues] = useState<FormValues>(() => toFormValues(item));
    const [errors, setErrors] = useState<FieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    // Per ogni etichetta proposta, l'id del cliente: la voce già collegata parte già risolta.
    const customerLookup = useCustomerLookup();
    const { reset: resetCustomerLookup } = customerLookup;

    useEffect(() => {
        if (!open) {
            return;
        }

        startTransition(() => {
            const initial = toFormValues(item);

            setValues(initial);
            setInitialValues(initial);
            setErrors({});
            resetCustomerLookup(item?.customer && item.customerId != null ? { [item.customer]: item.customerId } : {});
        });
    }, [open, item, resetCustomerLookup]);

    const setField = (field: keyof FormValues, value: string) => {
        setValues((previous) => ({ ...previous, [field]: value }));
        setErrors((previous) => ({ ...previous, [field]: undefined }));
    };

    const fail = (field: keyof FormValues, message: string) => {
        setErrors({ [field]: message });
        document.getElementById(`purchase-${field}`)?.focus();
    };

    const handleConfirm = async () => {
        if (!item || isSubmitting) {
            return;
        }

        const material = values.material.trim();
        const quantity = Number(values.quantity);

        if (material === "") {
            fail("material", "Il materiale non può essere vuoto");
            return;
        }

        if (!Number.isInteger(quantity) || quantity < 1) {
            fail("quantity", "La quantità deve essere un numero intero, almeno 1");
            return;
        }

        setIsSubmitting(true);

        try {
            const customerText = values.customer.trim();
            let customerId: number | null = null;

            if (customerText !== "") {
                customerId =
                    customerLookup.idOf(values.customer) ?? (await findCustomerByText(values.customer))?.id ?? null;

                if (customerId == null) {
                    fail("customer", "Seleziona un cliente esistente o lascia il campo vuoto.");
                    return;
                }
            }

            await updatePurchase(item.id, {
                material,
                quantity,
                customerId,
                note: values.note.trim() || null,
            });
            await onSaved();
            onOpenChange(false);
            toast.success("Voce aggiornata");
        } catch (error) {
            toast.error(getApiErrorMessage(error, "Impossibile salvare la voce"));
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <CustomDialog
            open={open}
            contentClassName={wideFormDialogClassName}
            onOpenChange={onOpenChange}
            isDirty={hasFormChanged(values, initialValues)}
            title="Modifica voce"
            confirmLabel={isSubmitting ? "Salvataggio..." : "Salva"}
            confirmIcon={Save}
            cancelLabel="Annulla"
            onCancel={() => onOpenChange(false)}
            onConfirm={() => void handleConfirm()}
            cancelDisabled={isSubmitting}
            confirmDisabled={isSubmitting}
            content={
                <div className="grid gap-4">
                    <FormField id="purchase-material" label="Materiale" required error={errors.material}>
                        <Input
                            {...fieldProps("purchase-material", { error: errors.material, required: true })}
                            maxLength={255}
                            value={values.material}
                            onChange={(event) => setField("material", event.target.value)}
                        />
                    </FormField>
                    <FormField id="purchase-quantity" label="Quantità" required error={errors.quantity}>
                        <Input
                            {...fieldProps("purchase-quantity", { error: errors.quantity, required: true })}
                            type="number"
                            min={1}
                            step={1}
                            inputMode="numeric"
                            value={values.quantity}
                            onChange={(event) => setField("quantity", event.target.value)}
                        />
                    </FormField>
                    <FormField id="purchase-customer" label="Cliente" error={errors.customer}>
                        <InputWithAdd
                            id="purchase-customer"
                            {...fieldErrorAria("purchase-customer", errors.customer)}
                            placeholder="Cliente (facoltativo)"
                            value={values.customer}
                            onSearch={customerLookup.search}
                            isSelectedOption={customerLookup.idOf(values.customer) != null}
                            onChange={(customer) => setField("customer", customer)}
                        />
                    </FormField>
                    <FormField id="purchase-note" label="Note" error={errors.note}>
                        <Textarea
                            {...fieldProps("purchase-note", { error: errors.note })}
                            maxLength={4000}
                            rows={3}
                            value={values.note}
                            onChange={(event) => setField("note", event.target.value)}
                        />
                    </FormField>
                </div>
            }
        />
    );
};

export default EditPurchaseDialog;
