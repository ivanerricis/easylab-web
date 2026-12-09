import { motionAttribute } from "@/lib/theme";

/**
 * Vero se le animazioni vanno evitate, secondo l'impostazione «Animazioni» dell'utente
 * (attributo `data-motion` su `<html>`, scritto da `lib/theme.ts`):
 *
 * - `off` (Assenti): sempre;
 * - `system` (Sistema): solo se il sistema operativo chiede di ridurre il movimento;
 * - `on` (Presenti) o attributo assente: mai, anche se il sistema chiede di ridurlo.
 *
 * Serve al codice che anima da sé (JavaScript): le transizioni e le animazioni CSS seguono
 * l'impostazione da sole, vedi il blocco `data-motion` in `index.css`.
 */
export const prefersReducedMotion = (): boolean => {
    const mode = document.documentElement.getAttribute(motionAttribute);

    if (mode === "off") {
        return true;
    }

    return mode === "system" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
};
