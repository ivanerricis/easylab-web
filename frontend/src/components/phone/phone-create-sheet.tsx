import type { ContractSubmitValues } from "@/components/dialogs/create/createContractDialog";
import type { CustomerSubmitValues } from "@/components/dialogs/create/createCustomerDialog";
import PhoneSheet from "@/components/phone/phone-sheet";
import { useCreateInterventionFlow } from "@/hooks/useCreateEntityFlow";
import { createContract, createCustomer } from "@/lib/api";
import { toContractCreatePayload } from "@/lib/contractForm";
import { toCustomerPayload } from "@/lib/customers";
import { lazyWithPrefetch, usePrefetchWhenIdle } from "@/lib/lazyDialog";
import { FileSignature, FlaskConical, HardHat, ShoppingCart, UserPlus, Wallet, type LucideIcon } from "lucide-react";
import { Suspense, useState } from "react";
import { useNavigate } from "react-router-dom";

const { Component: CreateInterventionDialog, prefetch: prefetchIntervention } = lazyWithPrefetch(
    () => import("@/components/dialogs/create/createInterventionDialog")
);
const { Component: CreateCustomerDialog } = lazyWithPrefetch(
    () => import("@/components/dialogs/create/createCustomerDialog")
);
const { Component: CreateContractDialog } = lazyWithPrefetch(
    () => import("@/components/dialogs/create/createContractDialog")
);
const { Component: CashMovementDialog } = lazyWithPrefetch(
    () => import("@/components/dialogs/edit/cashMovementDialog")
);

type CreateKind = "intervention" | "lab" | "customer" | "contract" | "movement";

const options: { kind: CreateKind | "purchase"; label: string; icon: LucideIcon }[] = [
    { kind: "intervention", label: "Intervento", icon: HardHat },
    { kind: "lab", label: "Laboratorio", icon: FlaskConical },
    { kind: "customer", label: "Cliente", icon: UserPlus },
    { kind: "contract", label: "Contratto", icon: FileSignature },
    { kind: "movement", label: "Movimento", icon: Wallet },
    { kind: "purchase", label: "Acquisto", icon: ShoppingCart },
];

type PhoneCreateSheetProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Dopo una creazione riuscita: la pagina sotto rilegge i suoi dati. */
    onCreated: () => Promise<unknown>;
};

/**
 * «Crea» della barra in basso: le sei cose che si creano ogni giorno, da qualunque pagina. Usa gli stessi
 * dialoghi delle pagine; l'acquisto non ne ha uno (è la riga veloce della sua pagina), quindi porta lì con
 * il campo già pronto.
 */
const PhoneCreateSheet = ({ open, onOpenChange, onCreated }: PhoneCreateSheetProps) => {
    const navigate = useNavigate();
    // Il tipo resta quello aperto per ultimo anche a dialogo chiuso: smontarlo toglierebbe l'animazione di uscita.
    const [kind, setKind] = useState<CreateKind | null>(null);
    const [isDialogOpen, setIsDialogOpen] = useState(false);
    const handleCreateIntervention = useCreateInterventionFlow(onCreated);

    usePrefetchWhenIdle(prefetchIntervention);

    const handleSelect = (selected: CreateKind | "purchase") => {
        if (selected === "purchase") {
            navigate("/purchases", { state: { focusQuickAdd: true } });
            return;
        }

        setKind(selected);
        setIsDialogOpen(true);
    };

    const handleCreateCustomer = async (values: CustomerSubmitValues) => {
        await createCustomer(toCustomerPayload(values));
        void onCreated();
    };

    const handleCreateContract = async (values: ContractSubmitValues) => {
        await createContract(toContractCreatePayload(values));
        void onCreated();
    };

    const dialogProps = { open: isDialogOpen, onOpenChange: setIsDialogOpen };

    return (
        <>
            <PhoneSheet open={open} onOpenChange={onOpenChange} title="Crea">
                {(closeThen) => (
                    <div className="mt-4 grid grid-cols-3 gap-2.5">
                        {options.map(({ kind: optionKind, label, icon: Icon }) => (
                            <button
                                key={optionKind}
                                type="button"
                                onClick={() => closeThen(() => handleSelect(optionKind))}
                                className="flex h-24 cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl bg-muted/60 text-sm font-medium focus-outline outline-none active:bg-muted"
                            >
                                <Icon aria-hidden="true" className="size-6 text-primary-text" />
                                {label}
                            </button>
                        ))}
                    </div>
                )}
            </PhoneSheet>

            <Suspense fallback={null}>
                {kind === "intervention" || kind === "lab" ? (
                    <CreateInterventionDialog
                        // Un dialogo per tipo: quello iniziale si legge quando il modulo nasce.
                        key={kind}
                        {...dialogProps}
                        onSubmit={handleCreateIntervention}
                        initialType={kind === "lab" ? "lab" : undefined}
                    />
                ) : null}
                {kind === "customer" ? <CreateCustomerDialog {...dialogProps} onSubmit={handleCreateCustomer} /> : null}
                {kind === "contract" ? <CreateContractDialog {...dialogProps} onSubmit={handleCreateContract} /> : null}
                {kind === "movement" ? (
                    // Il saldo lo sa solo la pagina Cassa: un prelievo oltre i contanti lo ferma il server.
                    <CashMovementDialog {...dialogProps} movement={null} currentBalance={null} onSaved={onCreated} />
                ) : null}
            </Suspense>
        </>
    );
};

export default PhoneCreateSheet;
