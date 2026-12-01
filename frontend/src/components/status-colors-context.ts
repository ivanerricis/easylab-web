import { createContext, useCallback, useContext } from "react";
import {
    defaultStatusColors,
    resolveStatusColor,
    type StatusColor,
    type StatusColorMap,
    type StatusKey,
} from "@/lib/statusColors";

export type StatusColorsState = {
    /** Il colore di ogni significato: quelli di serie finché la scelta dell'amministratore non è arrivata. */
    colors: StatusColorMap;
    /** Dopo un salvataggio riuscito: aggiorna la scelta in tutta l'app, senza ricaricare. */
    setColors: (colors: StatusColorMap) => void;
};

export const StatusColorsContext = createContext<StatusColorsState>({
    colors: defaultStatusColors,
    setColors: () => {},
});

export const useStatusColors = () => useContext(StatusColorsContext);

/** Il colore scelto per un significato (`intervention.unpaid`, `report.open`, ...). */
export const useStatusColor = (key: StatusKey): StatusColor => useContext(StatusColorsContext).colors[key];

/**
 * Per le funzioni di colore (`getRowStatusColor`, `getStatusColor`) che restituiscono o un
 * significato o un colore semplice: dà il colore da disegnare. Stabile finché la scelta non cambia.
 */
export const useResolveStatusColor = () => {
    const { colors } = useContext(StatusColorsContext);

    return useCallback((value: string | undefined) => resolveStatusColor(colors, value), [colors]);
};
