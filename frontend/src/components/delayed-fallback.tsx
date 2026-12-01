import { useEffect, useState, type ReactNode } from "react";

/** Dopo quanto compare lo scheletro del `Suspense` di pagina: un chunk veloce non ne mostra nessuno. */
export const fallbackDelayMs = 300;

/**
 * Il fallback di un `Suspense` che compare solo se l'attesa dura più di `delayMs`. Prima, a ogni
 * cambio di pagina lo scheletro di rotta lampeggiava per un attimo anche con il codice già in
 * cache, e subito dopo la pagina mostrava il proprio. Qui resta vuoto all'inizio.
 */
const DelayedFallback = ({ children, delayMs = fallbackDelayMs }: { children: ReactNode; delayMs?: number }) => {
    const [isVisible, setIsVisible] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => setIsVisible(true), delayMs);

        return () => clearTimeout(timer);
    }, [delayMs]);

    return isVisible ? <>{children}</> : null;
};

export default DelayedFallback;
