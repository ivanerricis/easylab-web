import React from "react";
import type { ErrorInfo, ReactNode } from "react";
import UnhandledErrorPage from "@/pages/UnhandledErrorPage";

type AppErrorBoundaryProps = {
    children: ReactNode;
};

type AppErrorBoundaryState = {
    hasError: boolean;
    /** Il crash viene dal caricamento fallito del file di una pagina: vedi `isChunkLoadError`. */
    isChunkLoadError: boolean;
};

/**
 * Il file di una rotta `lazy` non si è caricato: il caso tipico è la scheda rimasta aperta su una
 * versione vecchia mentre il server è stato aggiornato, e i file con i nomi di prima non ci sono
 * più. I messaggi sono quelli dei browser (Chromium, Firefox, Safari) e di Vite.
 */
const isChunkLoadError = (error: unknown) =>
    error instanceof Error &&
    /dynamically imported module|Importing a module script failed|Failed to fetch dynamically|preload/i.test(
        error.message
    );

/** Entro quanto dal "Riprova" un nuovo errore vuol dire che il ridisegno non è bastato. */
const retryReloadWindowMs = 2000;

class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
    public state: AppErrorBoundaryState = {
        hasError: false,
        isChunkLoadError: false,
    };

    public static getDerivedStateFromError(error: unknown): AppErrorBoundaryState {
        return { hasError: true, isChunkLoadError: isChunkLoadError(error) };
    }

    /** Quando è stato premuto l'ultimo "Riprova" (ms), per capire se l'errore è tornato subito. */
    private lastRetryAt = 0;

    public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        console.error("Unhandled application error", error, errorInfo);

        // L'errore è ricomparso appena dopo "Riprova": ridisegnare non è servito, e senza questo
        // la stessa schermata tornava identica, come se il pulsante non facesse niente. Allora si
        // ricarica davvero la pagina, che riprende anche i file cambiati nel frattempo.
        if (Date.now() - this.lastRetryAt < retryReloadWindowMs) {
            this.lastRetryAt = 0;
            window.location.reload();
        }
    }

    private resetError = () => {
        this.lastRetryAt = Date.now();
        this.setState({ hasError: false, isChunkLoadError: false });
    };

    public render() {
        if (this.state.hasError) {
            // Con un file di pagina non caricato, azzerare lo stato non basta: React tiene in
            // memoria il caricamento fallito della rotta `lazy` e ridisegnando si ricadeva sullo
            // stesso errore anche quando il file era tornato raggiungibile. Lì "Riprova" ricarica
            // davvero la pagina (il default di `UnhandledErrorPage`); per gli altri errori resta il
            // reset, che non fa perdere lo stato del resto dell'app.
            //
            // Il file mancante quasi sempre vuol dire che l'app è stata aggiornata a scheda aperta:
            // il testo generico ("problema non gestito") faceva pensare a un guasto, mentre basta
            // ricaricare. Il pulsante principale, che ricarica, lo dice a chiare lettere.
            if (this.state.isChunkLoadError) {
                return (
                    <UnhandledErrorPage
                        title="È uscita una nuova versione"
                        message="L'app è stata aggiornata mentre la pagina era aperta: ricaricala per continuare."
                        retryLabel="Ricarica la pagina"
                        onLeave={this.resetError}
                    />
                );
            }

            return <UnhandledErrorPage onRetry={this.resetError} onLeave={this.resetError} />;
        }

        return this.props.children;
    }
}

export default AppErrorBoundary;
