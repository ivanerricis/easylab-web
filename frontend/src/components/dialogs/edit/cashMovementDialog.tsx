import CustomDialog, { wideFormDialogClassName } from "@/components/dialogs/customDialog";
import DatePickerField from "@/components/date-picker-field";
import EuroInput from "@/components/euro-input";
import FormField from "@/components/form-field";
import TimeField from "@/components/time-field";
import { Textarea } from "@/components/ui/textarea";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
    createCashMovement,
    getApiErrorMessage,
    getMissingCashInterventionRefs,
    updateCashMovement,
    type ManualCashKind,
} from "@/lib/api";
import { CashReasonText, extractInterventionRefs, hasInterventionRefs } from "@/lib/cashReason";
import { invalidEuroAmountMessage, parseEuroAmount } from "@/lib/euroAmount";
import { fieldErrorAria, fieldProps, hasFormChanged, reportFieldErrors } from "@/lib/formField";
import { cn, formatDateISO, formatEuro } from "@/lib/utils";
import type { CashMovementDto } from "@/types/dtos";
import { Minus, Plus, Save } from "lucide-react";
import { RadioGroup } from "radix-ui";
import { startTransition, useEffect, useState } from "react";
import { toast } from "sonner";

type Props = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Il movimento da modificare; `null` per registrarne uno nuovo. */
    movement: CashMovementDto | null;
    /** Il verso di partenza di un movimento nuovo (i pulsanti «Aggiunta» e «Prelievo» della pagina). */
    initialKind?: ManualCashKind;
    /** I contanti in cassa oggi, per dire come sarà il saldo dopo il salvataggio; `null` finché non è arrivato. */
    currentBalance: number | null;
    /** Chiamato a salvataggio riuscito, per ricaricare lista e riquadri. */
    onSaved: () => Promise<unknown> | void;
};

type FormValues = {
    kind: ManualCashKind;
    amount: string;
    date: string;
    time: string;
    reason: string;
};

type FieldErrors = Partial<Record<"amount" | "date" | "reason", string>>;

const pad = (value: number) => String(value).padStart(2, "0");

const toFormValues = (movement: CashMovementDto | null, initialKind: ManualCashKind): FormValues => {
    // Un movimento nuovo parte da adesso: chi registra un prelievo lo fa quasi sempre subito dopo.
    const at = movement ? new Date(movement.occurredAt) : new Date();

    return {
        kind: movement ? (movement.kind === "withdrawal" ? "withdrawal" : "deposit") : initialKind,
        amount: movement ? movement.amount.toFixed(2).replace(".", ",") : "",
        date: formatDateISO(at),
        time: `${pad(at.getHours())}:${pad(at.getMinutes())}`,
        reason: movement?.reason ?? "",
    };
};

const signedAmount = (kind: ManualCashKind, amount: number) => (kind === "withdrawal" ? -amount : amount);

const kindOptions: {
    kind: ManualCashKind;
    title: string;
    hint: string;
    icon: typeof Plus;
    selectedClassName: string;
}[] = [
    {
        kind: "deposit",
        title: "Aggiunta",
        hint: "Soldi messi in cassa",
        icon: Plus,
        selectedClassName: "border-emerald-600 bg-emerald-500/10 dark:border-emerald-400",
    },
    {
        kind: "withdrawal",
        title: "Prelievo",
        hint: "Soldi tolti dalla cassa",
        icon: Minus,
        selectedClassName: "border-destructive bg-destructive/10",
    },
];

/**
 * Registrare o correggere un'aggiunta o un prelievo di cassa. La motivazione è obbligatoria perché
 * finisce nel resoconto stampato; scrivendo `#numero` si collega un intervento, e un numero che non
 * esiste blocca il salvataggio (lo chiede al server mentre si scrive, senza aspettare l'invio).
 * Blocca il salvataggio anche un prelievo oltre i contanti presenti: il server lo controlla di
 * nuovo, qui lo si dice prima.
 */
const CashMovementDialog = ({
    open,
    onOpenChange,
    movement,
    initialKind = "deposit",
    currentBalance,
    onSaved,
}: Props) => {
    const [values, setValues] = useState<FormValues>(() => toFormValues(movement, initialKind));
    const [initialValues, setInitialValues] = useState<FormValues>(() => toFormValues(movement, initialKind));
    const [errors, setErrors] = useState<FieldErrors>({});
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [submitError, setSubmitError] = useState<string | null>(null);
    // L'esito dell'ultimo controllo degli interventi citati, legato ai numeri controllati: se la
    // motivazione cambia l'esito vecchio non vale più e il salvataggio aspetta quello nuovo.
    const [refCheck, setRefCheck] = useState<{ key: string; missing: number[] }>({ key: "", missing: [] });

    useEffect(() => {
        if (!open) {
            return;
        }

        startTransition(() => {
            const initial = toFormValues(movement, initialKind);

            setValues(initial);
            setInitialValues(initial);
            setErrors({});
            setSubmitError(null);
            setRefCheck({ key: "", missing: [] });
        });
    }, [open, movement, initialKind]);

    const setField = <K extends keyof FormValues>(field: K, value: FormValues[K]) => {
        setValues((previous) => ({ ...previous, [field]: value }));
        setSubmitError(null);

        if (field === "amount" || field === "date" || field === "reason") {
            setErrors((previous) => ({ ...previous, [field]: undefined }));
        }

        // "Scegli data e ora" vale per entrambi i campi: correggere l'ora toglie anche il rosso.
        if (field === "time") {
            setErrors((previous) => ({ ...previous, date: undefined }));
        }
    };

    // --- Interventi citati ---
    const debouncedReason = useDebouncedValue(values.reason, 400);
    const checkedKey = extractInterventionRefs(debouncedReason).join(",");
    const currentKey = extractInterventionRefs(values.reason).join(",");

    useEffect(() => {
        if (!open || checkedKey === "") {
            return;
        }

        const controller = new AbortController();

        getMissingCashInterventionRefs(checkedKey.split(",").map(Number), controller.signal)
            .then((missing) => setRefCheck({ key: checkedKey, missing }))
            .catch(() => {
                // Se il controllo non riesce non si blocca niente: il server lo ripete al salvataggio.
                if (!controller.signal.aborted) {
                    setRefCheck({ key: checkedKey, missing: [] });
                }
            });

        return () => controller.abort();
    }, [open, checkedKey]);

    const isCheckingRefs = currentKey !== "" && refCheck.key !== currentKey;
    const missingRefs = currentKey !== "" && refCheck.key === currentKey ? refCheck.missing : [];
    const missingRefsMessage =
        missingRefs.length === 0
            ? null
            : missingRefs.length === 1
              ? `L'intervento #${missingRefs[0]} non esiste.`
              : `Gli interventi ${missingRefs.map((id) => `#${id}`).join(", ")} non esistono.`;

    // --- Saldo ---
    const amount = parseEuroAmount(values.amount);
    const hasValidAmount = amount != null && Number.isFinite(amount) && amount > 0;
    // I contanti senza questo movimento: se si sta modificando, il suo vecchio effetto va tolto.
    const balanceWithout =
        currentBalance == null
            ? null
            : currentBalance -
              (movement ? signedAmount(movement.kind === "withdrawal" ? "withdrawal" : "deposit", movement.amount) : 0);
    const balanceAfter =
        balanceWithout != null && hasValidAmount ? balanceWithout + signedAmount(values.kind, amount) : null;
    const isNegative = balanceAfter != null && balanceAfter < 0;
    const balanceError = isNegative
        ? values.kind === "withdrawal"
            ? `Non ci sono abbastanza contanti: in cassa ci sono ${formatEuro(balanceWithout)}.`
            : `Così il saldo andrebbe sotto zero: senza questa aggiunta in cassa ci sono ${formatEuro(balanceWithout)}.`
        : null;

    const blockingMessage = missingRefsMessage ?? balanceError;

    const handleConfirm = async () => {
        if (isSubmitting) {
            return;
        }

        const reason = values.reason.trim();
        const amountError =
            amount == null
                ? "Scrivi l'importo"
                : Number.isNaN(amount)
                  ? invalidEuroAmountMessage
                  : amount <= 0
                    ? "L'importo deve essere maggiore di zero"
                    : undefined;
        const at = new Date(`${values.date}T${values.time}:00`);

        if (
            reportFieldErrors(
                {
                    amount: amountError,
                    date: values.date && values.time && !Number.isNaN(at.getTime()) ? undefined : "Scegli data e ora",
                    reason: reason === "" ? "La motivazione è obbligatoria" : undefined,
                },
                ["amount", "date", "reason"],
                setErrors,
                (field) => document.getElementById(`cash-${field}`)?.focus()
            )
        ) {
            return;
        }

        if (blockingMessage || isCheckingRefs || amount == null) {
            return;
        }

        setIsSubmitting(true);

        try {
            const payload = { kind: values.kind, amount, reason, occurredAt: at.toISOString() };

            if (movement) {
                await updateCashMovement(movement.id, payload);
            } else {
                await createCashMovement(payload);
            }

            await onSaved();
            onOpenChange(false);
            toast.success(
                movement
                    ? "Movimento aggiornato"
                    : values.kind === "withdrawal"
                      ? "Prelievo registrato"
                      : "Aggiunta registrata"
            );
        } catch (error) {
            // Dentro il dialogo e non in un toast: i rifiuti del server (cassa insufficiente, intervento
            // inesistente) riguardano quello che si sta scrivendo, e il dialogo resta aperto.
            setSubmitError(getApiErrorMessage(error, "Impossibile salvare il movimento"));
        } finally {
            setIsSubmitting(false);
        }
    };

    const isWithdrawal = values.kind === "withdrawal";
    const title = movement
        ? `Modifica ${isWithdrawal ? "prelievo" : "aggiunta"}`
        : `Nuov${isWithdrawal ? "o prelievo" : "a aggiunta"}`;

    const liveMessage = submitError ?? blockingMessage;

    return (
        <CustomDialog
            open={open}
            contentClassName={wideFormDialogClassName}
            onOpenChange={onOpenChange}
            isDirty={hasFormChanged(values, initialValues)}
            title={title}
            confirmLabel={isSubmitting ? "Salvataggio..." : "Salva"}
            confirmIcon={Save}
            cancelLabel="Annulla"
            onCancel={() => onOpenChange(false)}
            onConfirm={() => void handleConfirm()}
            cancelDisabled={isSubmitting}
            confirmDisabled={isSubmitting || blockingMessage != null || isCheckingRefs}
            content={
                <div className="grid gap-4">
                    {/* Radix `RadioGroup`: un solo Tab stop per il gruppo (la voce scelta) e frecce per
                        passare dall'una all'altra, come i radio nativi. Prima erano due bottoni
                        `role="radio"` a mano: ognuno era un Tab stop e le frecce non facevano niente. */}
                    <RadioGroup.Root
                        aria-label="Tipo di movimento"
                        value={values.kind}
                        onValueChange={(kind) => setField("kind", kind as ManualCashKind)}
                        className="grid grid-cols-2 gap-2"
                    >
                        {kindOptions.map((option) => {
                            const selected = values.kind === option.kind;

                            return (
                                <RadioGroup.Item
                                    key={option.kind}
                                    value={option.kind}
                                    className={cn(
                                        "flex cursor-pointer flex-col rounded-lg border bg-card p-3 text-left focus-outline hover:bg-muted/50",
                                        selected && option.selectedClassName
                                    )}
                                >
                                    <span className="flex items-center gap-1.5 text-base font-semibold">
                                        <option.icon className="size-4" aria-hidden="true" />
                                        {option.title}
                                    </span>
                                    <span className="text-sm text-muted-foreground">{option.hint}</span>
                                </RadioGroup.Item>
                            );
                        })}
                    </RadioGroup.Root>

                    {/* Data e ora in due campi separati, come negli interventi: nello stesso campo
                        l'ora (larga quanto il suo contenitore) schiacciava la data a due cifre. */}
                    <div className="grid gap-4 sm:grid-cols-3">
                        <FormField id="cash-amount" label="Importo (€)" required error={errors.amount}>
                            <EuroInput
                                {...fieldProps("cash-amount", { error: errors.amount, required: true })}
                                placeholder="0,00"
                                value={values.amount}
                                onChange={(event) => setField("amount", event.target.value)}
                            />
                        </FormField>
                        <FormField id="cash-date" label="Data" required error={errors.date}>
                            <DatePickerField
                                id="cash-date"
                                {...fieldErrorAria("cash-date", errors.date)}
                                value={values.date}
                                onValueChange={(value) => setField("date", value)}
                            />
                        </FormField>
                        {/* L'errore "Scegli data e ora" riguarda entrambi i campi: sta nel paragrafo della data
                            (`cash-date-error`) e l'ora lo richiama con lo stesso `aria-describedby`. */}
                        <FormField id="cash-time" label="Ora" required>
                            <TimeField
                                id="cash-time"
                                {...fieldErrorAria("cash-date", errors.date)}
                                value={values.time}
                                onValueChange={(value) => setField("time", value)}
                            />
                        </FormField>
                    </div>

                    <FormField
                        id="cash-reason"
                        label="Motivazione"
                        required
                        error={errors.reason}
                        description="Obbligatoria: comparirà nel resoconto stampato. Scrivi #numero (es. #1471) per collegare un intervento, anche più di uno."
                    >
                        <Textarea
                            {...fieldProps("cash-reason", { error: errors.reason, required: true })}
                            maxLength={1000}
                            rows={3}
                            placeholder="Es. acquisto ricambio per #1471"
                            value={values.reason}
                            onChange={(event) => setField("reason", event.target.value)}
                        />
                    </FormField>

                    {hasInterventionRefs(values.reason) ? (
                        <p className="text-sm text-muted-foreground">
                            Anteprima: <CashReasonText reason={values.reason} />
                        </p>
                    ) : null}

                    <p
                        aria-live="polite"
                        className={cn(
                            "min-h-5 text-sm",
                            liveMessage ? "text-destructive-text" : "text-muted-foreground"
                        )}
                    >
                        {liveMessage ??
                            (balanceAfter != null
                                ? `Dopo il salvataggio il saldo sarà ${formatEuro(balanceAfter)}.`
                                : "")}
                    </p>
                </div>
            }
        />
    );
};

export default CashMovementDialog;
