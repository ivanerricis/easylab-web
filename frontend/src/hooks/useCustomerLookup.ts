import { useCallback, useState } from "react";
import { listCustomers } from "@/lib/api";
import { formatCustomerOption } from "@/lib/customers";

/**
 * La casella «Cliente» dei dialoghi: i suggerimenti cercati sul server, e l'id di ogni etichetta
 * già vista. Un testo senza id è scritto a mano e si risolve al salvataggio (`resolveCustomerId`).
 */
export const useCustomerLookup = () => {
    const [idByOption, setIdByOption] = useState<Record<string, number>>({});

    /** Per `onSearch` di `InputWithAdd`. */
    const search = useCallback(async (query: string, signal: AbortSignal) => {
        const customers = await listCustomers({ pageSize: 8, search: query || undefined, signal });
        const options = customers.items.map((customer) => [formatCustomerOption(customer), customer.id] as const);

        setIdByOption((previous) => ({ ...previous, ...Object.fromEntries(options) }));

        return options.map(([label]) => label);
    }, []);

    /** Registra un cliente già noto (creato dal dialogo, o trovato): vale come scelto dall'elenco. */
    const remember = useCallback(
        (label: string, id: number) => setIdByOption((previous) => ({ ...previous, [label]: id })),
        []
    );

    return {
        /** L'id di un'etichetta scelta dai suggerimenti, o `null` se è solo testo. */
        idOf: (label: string): number | null => idByOption[label] ?? null,
        search,
        remember,
        /** Riparte da zero all'apertura, con il solo cliente di partenza se c'è. */
        reset: setIdByOption,
    };
};
