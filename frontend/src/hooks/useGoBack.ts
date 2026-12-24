import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/**
 * "Torna indietro" delle schede: la pagina precedente, se ce n'è una in questa applicazione;
 * altrimenti l'elenco da cui la scheda di solito si apre.
 *
 * Prima era un `navigate(-1)` e basta. Da quando "Apri" è un link, una scheda si può aprire
 * in un'altra scheda del browser (Ctrl+clic), o arrivarci da un link incollato: lì non c'è
 * una pagina precedente, e la freccia non faceva niente — o peggio portava fuori dall'app.
 * React Router dà `key === "default"` proprio alla prima voce della cronologia che gestisce. Ma un
 * `replace` (cambio di tab, filtro o pagina nella scheda) le dà una chiave nuova: per quello si
 * guarda anche `idx`, la posizione che il router tiene in `history.state` e che `replace` conserva.
 */
export const useGoBack = (fallbackPath: string) => {
    const navigate = useNavigate();
    const { key } = useLocation();

    return useCallback(() => {
        const state = window.history.state as { idx?: number } | null;

        if (key === "default" || state?.idx === 0) {
            navigate(fallbackPath, { replace: true });
            return;
        }

        navigate(-1);
    }, [fallbackPath, key, navigate]);
};
