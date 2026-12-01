import { useEffect, useMemo, useState, type ReactNode } from "react";
import { StatusColorsContext } from "@/components/status-colors-context";
import { useAuth } from "@/components/use-auth";
import { getStatusColorSettings } from "@/lib/api/settings";
import { defaultStatusColors, toStatusColorMap, type StatusColorMap } from "@/lib/statusColors";

/**
 * Carica una volta sola, appena c'è una sessione, i colori di stato scelti dall'amministratore e li
 * mette a disposizione di tutta l'app. Finché non arrivano (o se la richiesta fallisce) valgono
 * quelli di serie: una tabella colorata in modo sbagliato per un attimo è meglio di una che aspetta.
 */
export const StatusColorsProvider = ({ children }: { children: ReactNode }) => {
    const { user } = useAuth();
    const userId = user?.id;
    const [colors, setColors] = useState<StatusColorMap>(defaultStatusColors);

    useEffect(() => {
        if (userId === undefined) {
            return;
        }

        let cancelled = false;

        getStatusColorSettings()
            .then((loaded) => {
                if (!cancelled) {
                    setColors(toStatusColorMap(loaded));
                }
            })
            .catch(() => {
                // Restano i colori di serie.
            });

        return () => {
            cancelled = true;
        };
    }, [userId]);

    const value = useMemo(() => ({ colors, setColors }), [colors]);

    return <StatusColorsContext.Provider value={value}>{children}</StatusColorsContext.Provider>;
};
