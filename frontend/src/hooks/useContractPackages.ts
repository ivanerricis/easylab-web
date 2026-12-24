import { startTransition, useEffect, useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage, listContractPackages } from "@/lib/api";
import type { ContractPackageDto } from "@/types/dtos";

/** Il listino dei pacchetti di assistenza, chiesto al server a ogni apertura del dialogo. */
export const useContractPackages = (open: boolean) => {
    const [packages, setPackages] = useState<ContractPackageDto[]>([]);
    const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        if (!open) {
            return;
        }

        const controller = new AbortController();

        startTransition(() => setStatus("loading"));

        listContractPackages(controller.signal)
            .then((items) => {
                setPackages(items);
                setStatus("ready");
            })
            .catch((error) => {
                if (controller.signal.aborted) {
                    return;
                }

                setStatus("error");
                toast.error(getApiErrorMessage(error, "Impossibile caricare i pacchetti di assistenza"));
            });

        return () => controller.abort();
    }, [open, attempt]);

    return { packages, status, retry: () => setAttempt((n) => n + 1) };
};
