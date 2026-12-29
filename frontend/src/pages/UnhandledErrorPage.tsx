import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";

type UnhandledErrorPageProps = {
    title?: string;
    message?: string;
    onRetry?: () => void;
    /** Il testo del pulsante principale (di serie "Riprova"). */
    retryLabel?: string;
    /**
     * Chiamata quando si va alla dashboard con la navigazione dell'app. Serve al confine
     * d'errore che mostra la pagina: cambiando solo la rotta resterebbe in stato d'errore e
     * continuerebbe a mostrarla anche sulla dashboard, quindi deve azzerarsi.
     */
    onLeave?: () => void;
};

const DashboardButton = ({ onClick }: { onClick: () => void }) => (
    <Button className="w-full sm:w-auto" variant="outline" onClick={onClick}>
        <Home className="size-4" />
        Vai alla dashboard
    </Button>
);

// Componente a parte perché `useNavigate` si può chiamare solo dentro un router, mentre la
// pagina la monta anche il confine d'errore più esterno, e prima o poi può stare fuori.
const RouterDashboardButton = ({ onLeave }: { onLeave?: () => void }) => {
    const navigate = useNavigate();

    // Cambio di rotta senza ricaricare: prima `window.location.href` riscaricava tutta
    // l'app (bundle, sessione, stato) per tornare a una pagina che l'app sa già mostrare.
    return (
        <DashboardButton
            onClick={() => {
                navigate("/dashboard");
                onLeave?.();
            }}
        />
    );
};

const UnhandledErrorPage = ({
    title = "Si è verificato un errore inatteso",
    message = "Abbiamo riscontrato un problema non gestito. Prova a ricaricare la pagina oppure torna alla dashboard.",
    onRetry,
    retryLabel = "Riprova",
    onLeave,
}: UnhandledErrorPageProps) => {
    // Senza router (confine d'errore fuori da `BrowserRouter`) si ricade sulla navigazione
    // completa, l'unica che funzioni lì.
    const inRouter = useInRouterContext();
    const containerRef = useRef<HTMLDivElement>(null);
    const [isInsideMain, setIsInsideMain] = useState(false);

    // Fuori dal layout (il crash del layout stesso, preso dal confine d'errore in App.tsx) la
    // pagina è tutto quello che c'è, e deve essere lei il contenuto principale. Dentro il layout
    // il `<main>` c'è già, e un secondo annidato lo screen reader lo annuncerebbe due volte.
    // Si guarda il DOM invece di passare una prop perché la pagina la montano sia la rotta
    // `/error` sia i due `AppErrorBoundary`, e nessuno dei tre sa dove si trova. È `role` e
    // non il tag: cambiare tag rimonterebbe la card, cambiare un attributo no. Il layout
    // effect corre prima che la pagina si veda.
    useLayoutEffect(() => {
        setIsInsideMain(Boolean(containerRef.current?.parentElement?.closest("main")));
    }, []);

    return (
        // `w-full`: dentro il layout la pagina sta in un `main` flex a riga, e senza larghezza piena
        // il contenitore si stringeva sulla card, che finiva schiacciata a sinistra invece che al
        // centro. Fuori dal layout (quando la mostra `AppErrorBoundary`) non cambia niente.
        <div
            ref={containerRef}
            role={isInsideMain ? undefined : "main"}
            className="flex min-h-[calc(100vh-7rem)] w-full items-center justify-center px-4"
        >
            {/* La sfumatura finisce su `card`, non su `background`: con lo sfondo pagina ora più
                scuro delle card, la card risultava grigia invece che bianca come tutte le altre. */}
            <Card className="w-full max-w-xl border-destructive/25 bg-gradient-to-br from-destructive/5 via-card to-card">
                <CardHeader>
                    <div className="mb-2 flex size-12 items-center justify-center rounded-(--radius-pill) bg-destructive/15 text-destructive">
                        <AlertTriangle className="size-6" />
                    </div>
                    {/* `h1`: è il titolo della pagina, l'unico. Da `div` lo screen reader non trovava
                        nessun titolo, e chi naviga per titoli non capiva cosa fosse successo. */}
                    <CardTitle as="h1" className="text-xl font-semibold">
                        {title}
                    </CardTitle>
                    <p className="text-sm text-muted-foreground">{message}</p>
                </CardHeader>

                {/* `flex-col-reverse` sotto `sm`: "Riprova", l'azione principale, sta per ultima nel markup
                    (a destra su desktop) e su telefono finisce in cima, come nel resto dell'app. */}
                <CardContent className="flex flex-col-reverse gap-2 sm:flex-row">
                    {inRouter ? (
                        <RouterDashboardButton onLeave={onLeave} />
                    ) : (
                        <DashboardButton
                            onClick={() => {
                                window.location.href = "/dashboard";
                            }}
                        />
                    )}

                    <Button
                        className="w-full sm:w-auto"
                        onClick={() => {
                            if (onRetry) {
                                onRetry();
                                return;
                            }

                            window.location.reload();
                        }}
                    >
                        <RotateCcw className="size-4" />
                        {retryLabel}
                    </Button>
                </CardContent>
            </Card>
        </div>
    );
};

export default UnhandledErrorPage;
