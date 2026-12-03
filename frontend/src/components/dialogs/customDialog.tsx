import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "../ui/dialog";
import type { LucideIcon } from "lucide-react";
import { useDialogHistoryEntry } from "@/hooks/useDialogHistoryEntry";

type Props = Readonly<{
    content?: ReactNode;
    contentClassName?: string;
    /** Classi in più per la riga dei pulsanti. */

    open?: boolean;
    onOpenChange?: (open: boolean) => void;

    title?: ReactNode;
    description?: ReactNode;

    cancelLabel?: ReactNode;
    confirmLabel?: ReactNode;
    /**
     * L'icona del pulsante di conferma, come componente (`confirmIcon={Save}`): la misura la
     * decide questo dialogo, uguale per tutti.
     *
     * Senza, il pulsante non ha icona. Prima il default era il floppy di "Salva", o il cestino
     * con `destructive`: giusti per i moduli e per "Elimina", ma finivano anche su "Invia"
     * (che manda un'email al cliente), "Attiva", "Aggiorna adesso", "Ripristina", "Disabilita"
     * — l'icona prometteva un'azione e il pulsante ne faceva un'altra. Con il default vuoto un
     * dialogo nuovo può al più non avere icona, non averne una sbagliata.
     */
    confirmIcon?: LucideIcon;

    onCancel?: () => void;
    onConfirm?: () => void;

    cancelDisabled?: boolean;
    confirmDisabled?: boolean;

    showCancelButton?: boolean;
    showConfirmButton?: boolean;

    destructive?: boolean;
    preventOutsideClose?: boolean;
    /**
     * Dove va il focus all'apertura. Radix lo dà al primo elemento focalizzabile; un dialogo il
     * cui campo principale non è il primo (la 2FA ha il QR e la chiave prima del codice) lo
     * sposta qui, con `event.preventDefault()` e poi `.focus()` sul campo.
     */
    onOpenAutoFocus?: (event: Event) => void;
    /**
     * Il modulo ha modifiche non salvate. In quel caso Esc, la X e il clic fuori non chiudono
     * subito: prima chiedono se buttare via quello che si è scritto.
     *
     * "Annulla" invece chiude senza chiedere, perché è già una scelta esplicita di rinunciare;
     * anche la chiusura dopo un salvataggio riuscito non passa di qui, perché i dialoghi la
     * fanno chiamando direttamente il proprio `onOpenChange(false)`. La domanda serve per i
     * gesti che si fanno per sbaglio: un Esc di troppo su un report da venti campi.
     */
    isDirty?: boolean;
}>;

/** La sfumatura che dice che il corpo del dialogo scorre da questa parte (vedi sopra). */
const ScrollFade = ({ edge, visible }: { edge: "top" | "bottom"; visible: boolean }) => (
    <div
        aria-hidden="true"
        className={cn(
            "pointer-events-none absolute inset-x-0 h-4 transition-opacity",
            edge === "top"
                ? "top-0 bg-linear-to-b from-black/10 to-transparent dark:from-black/40"
                : "bottom-0 bg-linear-to-t from-black/10 to-transparent dark:from-black/40",
            visible ? "opacity-100" : "opacity-0"
        )}
    />
);

const CustomDialog = ({
    content,
    open,
    onOpenChange,
    title,
    description,
    cancelLabel = "Annulla",
    confirmLabel = "Conferma",
    confirmIcon: ConfirmIcon,
    onCancel,
    onConfirm,
    cancelDisabled = false,
    confirmDisabled = false,
    showCancelButton = true,
    showConfirmButton = true,
    destructive = false,
    preventOutsideClose = false,
    onOpenAutoFocus,
    isDirty = false,
    contentClassName,
}: Props) => {
    const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);
    const keepEditingButtonRef = useRef<HTMLButtonElement>(null);
    const [bodyElement, setBodyElement] = useState<HTMLDivElement | null>(null);
    const [scrollEdges, setScrollEdges] = useState({ top: false, bottom: false });

    const updateScrollEdges = useCallback(() => {
        if (!bodyElement) {
            return;
        }

        const top = bodyElement.scrollTop > 1;
        const bottom = bodyElement.scrollHeight - bodyElement.scrollTop - bodyElement.clientHeight > 1;
        setScrollEdges((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
    }, [bodyElement]);

    // Il corpo scorre solo quando il dialogo tocca il limite dello schermo, e senza un segnale
    // non si vede che sotto (o sopra) c'è altro: nella modifica del report a 1280×720 un riquadro
    // intero stava sotto i pulsanti. Una sfumatura ai bordi dice da che parte si può scorrere.
    // Si ricalcola quando cambia la misura del corpo o di un suo figlio (un passo nuovo, un errore
    // sotto un campo, un'area di testo che cresce), non solo quando si scorre: l'osservatore scatta
    // anche alla prima osservazione, quindi lo stato iniziale arriva da lì.
    useEffect(() => {
        if (!bodyElement) {
            return;
        }

        const resizeObserver = new ResizeObserver(updateScrollEdges);
        const observeChildren = () => {
            resizeObserver.disconnect();
            resizeObserver.observe(bodyElement);

            for (const child of Array.from(bodyElement.children)) {
                resizeObserver.observe(child);
            }
        };
        const mutationObserver = new MutationObserver(observeChildren);

        observeChildren();
        mutationObserver.observe(bodyElement, { childList: true });
        return () => {
            resizeObserver.disconnect();
            mutationObserver.disconnect();
        };
    }, [bodyElement, updateScrollEdges]);

    const handleOpenChange = (nextOpen: boolean) => {
        if (!nextOpen && isDirty) {
            setIsDiscardConfirmOpen(true);
            return;
        }

        onOpenChange?.(nextOpen);
    };

    const handleDiscard = () => {
        setIsDiscardConfirmOpen(false);
        onOpenChange?.(false);
    };

    // "Indietro" del telefono o del browser chiude il dialogo, con le stesse regole di Esc e
    // del clic fuori: la domanda se il modulo è sporco, niente se un'operazione in corso
    // (`preventOutsideClose`) non lo permette. Con la domanda già aperta, un secondo Indietro
    // vale "Continua a modificare": è il gesto di chi vuole uscire dalla domanda, non dal
    // modulo. In tutti i casi in cui il dialogo resta aperto la voce della cronologia si
    // rimette (vedi `useDialogHistoryEntry`).
    useDialogHistoryEntry(open === true, () => {
        if (isDiscardConfirmOpen) {
            setIsDiscardConfirmOpen(false);
            return true;
        }

        if (preventOutsideClose) {
            return true;
        }

        if (isDirty) {
            setIsDiscardConfirmOpen(true);
            return true;
        }

        onOpenChange?.(false);
        return false;
    });

    // Chiudere la scheda o ricaricare con un modulo sporco: la domanda del browser, l'unica
    // possibile lì (il testo lo decide lui). Senza, un F5 o un tocco di troppo sulla X della
    // scheda buttava via il report senza chiedere niente.
    const guardsUnload = open === true && isDirty;

    useEffect(() => {
        if (!guardsUnload) {
            return;
        }

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            // I browser più vecchi chiedono conferma solo con `returnValue` impostato.
            event.returnValue = "";
        };

        window.addEventListener("beforeunload", handleBeforeUnload);
        return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    }, [guardsUnload]);

    return (
        <Dialog open={open} onOpenChange={handleOpenChange}>
            <DialogContent
                className={cn(
                    // Il testo dei campi (`Input`, `Textarea`) è più grande qui che nel resto
                    // dell'app: deciso una volta sola qui, non più a ogni campo. Prima ogni
                    // dialogo doveva ricordarsi un `text-lg!` per campo — un campo nuovo che se
                    // lo dimenticava usciva più piccolo dei suoi vicini. `**:` perché i campi non
                    // sono figli diretti di `DialogContent`, ma annidati dentro `FormField`,
                    // `EuroInput` e simili; `!` per vincere `md:text-sm`, che l'`Input` di base
                    // applica da `md` in su. Lo stesso per il trigger dei `Select`: era `text-lg`
                    // di suo, ma ora segue `Input` (`md:text-sm`) per stare alla pari del campo di
                    // ricerca nelle barre dei filtri, e nei dialoghi va riportato alla misura dei
                    // campi accanto.
                    "**:data-[slot=input]:text-lg! **:data-[slot=select-trigger]:text-lg! **:data-[slot=textarea]:text-lg!",
                    // Anche l'altezza, 40px per tutti: i campi con suggerimenti (cliente,
                    // dispositivo, difetto) erano a 40px per stare alla pari del "+" accanto, mentre
                    // un `Input` semplice (la password) e i menu a tendina restavano ai 36px di
                    // serie, e sulla stessa griglia si vedeva lo scalino. Su schermo touch 44px,
                    // come i pulsanti (vedi `button.tsx`): questa regola vince su quella dei campi.
                    "**:data-[slot=input]:h-10 **:data-[slot=select-trigger]:data-[size=default]:h-10",
                    "pointer-coarse:**:data-[slot=input]:h-11 pointer-coarse:**:data-[slot=select-trigger]:data-[size=default]:h-11",
                    // Mai più alto dello schermo: una colonna flex alta al massimo lo schermo meno
                    // 1rem per lato (il limite di `DialogContent`, ripetuto qui perché è su questo
                    // che conta il layout), in cui scorre solo il corpo (vedi sotto) e titolo e
                    // pulsanti restano sempre visibili. Prima il dialogo era alto quanto il contenuto e,
                    // centrato con `-translate-y-1/2`, usciva da entrambi i lati: "Nuovo cliente"
                    // a 360×640 andava da −63 a 703px, con il titolo e "Salva" fuori schermo e
                    // irraggiungibili (lo scroll della pagina sotto è bloccato). I dialoghi a
                    // passi, che su telefono fissano un'altezza loro, restano come sono: la loro
                    // è già entro questo limite.
                    "flex max-h-[calc(100dvh-2rem)] flex-col pt-4",
                    destructive ? "border! border-destructive!" : "border! border-primary!",
                    contentClassName
                )}
                // Senza sottotitolo niente `aria-describedby`: Radix altrimenti lo punta a una descrizione
                // che non c'è e avvisa in console. I moduli non hanno più il "…e conferma per salvare".
                {...(description ? {} : { "aria-describedby": undefined })}
                onOpenAutoFocus={onOpenAutoFocus}
                // Copre anche il clic fuori: Radix chiama `onInteractOutside` pure per quello,
                // subito dopo `onPointerDownOutside`, sullo stesso evento (vedi
                // `usePointerDownOutside` in `@radix-ui/react-dismissable-layer`), quindi un
                // secondo gestore solo per quel caso ripeteva la stessa regola di
                // `preventOutsideClose` con lo stesso risultato. Verificato leggendo il
                // sorgente della libreria, non con un test: jsdom non simula un vero clic fuori
                // dal dialogo (nemmeno un `<Dialog.Root>` Radix nudo lo smette in test), quindi
                // qui non c'è un modo affidabile di provarlo automaticamente.
                onInteractOutside={(event) => {
                    if (preventOutsideClose) {
                        event.preventDefault();
                        return;
                    }

                    const target = event.target;

                    if (target instanceof HTMLElement && target.closest('[data-slot="select-content"]')) {
                        event.preventDefault();
                    }
                }}
            >
                {/*
                    `noValidate`: i dialoghi controllano i campi da sé e mostrano l'errore sotto
                    quello sbagliato, tutti insieme e con il focus sul primo. Senza, la validazione
                    nativa del browser partiva prima — un `required` vuoto o un `min` violato
                    bloccavano l'invio con il fumetto "Compila questo campo" — e i messaggi
                    scritti per quei casi non comparivano mai.
                */}
                {/* Colonna flex: di solito non cambia niente (il form è alto quanto il contenuto),
                    ma quando il dialogo tocca il limite dello schermo, o ha un'altezza fissa (i
                    dialoghi a passi su telefono), il contenuto prende lo spazio che resta e
                    scorre, con i pulsanti fermi in fondo. */}
                <form
                    noValidate
                    className="flex min-h-0 flex-1 flex-col"
                    onSubmit={(event) => {
                        event.preventDefault();
                        onConfirm?.();
                    }}
                    onKeyDown={(event) => {
                        // Ctrl+Invio (⌘+Invio su Mac) conferma da qualunque campo. L'Invio da solo
                        // già invia il modulo, ma non dalle aree di testo — Note, descrizioni —
                        // dove va a capo, ed è proprio lì che si finisce di compilare.
                        if (
                            (event.ctrlKey || event.metaKey) &&
                            event.key === "Enter" &&
                            showConfirmButton &&
                            !confirmDisabled
                        ) {
                            event.preventDefault();
                            onConfirm?.();
                        }
                    }}
                >
                    {/* `mb-4`: il form non è una griglia, quindi il `gap` di DialogContent non
                        arriva fra intestazione e contenuto, e la prima etichetta stava attaccata
                        al titolo (0px). Alcuni contenuti aggiungono un loro `py-*`, che si somma. */}
                    {/* `mb-2` e non `mb-4`, e `pt-4` sul dialogo: lo spazio sopra e sotto il titolo
                        costava altezza a tutti i moduli, e quello dell'intervento superava lo schermo. */}
                    <DialogHeader className="mb-2 pr-8">
                        {title ? <DialogTitle className="text-lg font-semibold">{title}</DialogTitle> : null}
                        {description ? <DialogDescription>{description}</DialogDescription> : null}
                    </DialogHeader>

                    {/* Il corpo è la sola parte che scorre, quando il dialogo tocca il limite
                        dello schermo. `-m-1 p-1`: `overflow` taglia anche in orizzontale, e senza
                        quei 4px di margine l'anello del focus e quello rosso dei campi invalidi
                        (3px) restavano tagliati sui bordi. `flex-col` perché i contenuti dei
                        dialoghi a passi prendono con `flex-1` lo spazio che resta.
                        `relative`: ancora qui gli elementi `absolute` dei campi (il `<select>`
                        nascosto che Radix tiene accanto a ogni menu a tendina, i testi `sr-only`).
                        Senza un antenato posizionato il loro blocco contenitore era il dialogo, che
                        non li tagliava: restavano alla loro posizione dentro il corpo scorrevole e
                        allungavano lo scroll del dialogo stesso: da telefono, un dialogo con più di uno
                        schermo di campi e due menu a tendina in fondo scorreva per 365px di vuoto,
                        con due scroll uno dentro l'altro.
                        `pb-4`: l'etichetta d'errore dell'ultimo campo esce di circa 10px dal suo
                        bordo (è `absolute`, ma conta nello scorrimento): senza quello spazio il
                        dialogo si metteva a scorrere, e il fondo sfumato la copriva. */}
                    <div className="relative flex min-h-0 flex-1 flex-col">
                        <div
                            ref={setBodyElement}
                            onScroll={updateScrollEdges}
                            className="relative -m-1 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain p-1 pb-4"
                        >
                            {content}
                        </div>
                        <ScrollFade edge="top" visible={scrollEdges.top} />
                        <ScrollFade edge="bottom" visible={scrollEdges.bottom} />
                    </div>

                    {(showCancelButton || showConfirmButton) && (
                        <DialogFooter className={cn("mt-2 flex-row *:flex-1 sm:*:flex-none")}>
                            {showCancelButton && (
                                <Button
                                    type="button"
                                    size={"lg"}
                                    className="text-lg"
                                    variant="outline"
                                    onClick={onCancel}
                                    disabled={cancelDisabled}
                                >
                                    {cancelLabel}
                                </Button>
                            )}

                            {showConfirmButton && (
                                <Button
                                    type="submit"
                                    size={"lg"}
                                    variant={destructive ? "destructive" : "default"}
                                    disabled={confirmDisabled}
                                >
                                    {ConfirmIcon ? <ConfirmIcon className="size-5" /> : null}
                                    <span className="text-lg">{confirmLabel}</span>
                                </Button>
                            )}
                        </DialogFooter>
                    )}
                </form>

                {/* Annidato nel dialogo del modulo, non accanto: Radix gestisce così lo
                    strato sopra lo strato, e Esc chiude solo questa domanda. */}
                <Dialog open={isDiscardConfirmOpen} onOpenChange={setIsDiscardConfirmOpen}>
                    {/* `sm:max-w-lg`, non `md`: i due pulsanti affiancati vogliono 419px, più dei
                        398px che restano dentro un `max-w-md` tolti bordo e padding. Essendo
                        `shrink-0` e `whitespace-nowrap` non si stringevano — allargavano invece la
                        colonna della griglia (le celle nascono `min-width: auto`), e header e
                        footer sbordavano nel padding destro: 25px di margine a sinistra, 4 a
                        destra. */}
                    <DialogContent
                        className="border! border-destructive! sm:max-w-lg"
                        showCloseButton={false}
                        // Il focus va al pulsante sicuro, che nel markup sta per ultimo: Radix
                        // all'apertura mette a fuoco il primo elemento focalizzabile e ignora
                        // `autoFocus`, quindi senza questo toccava a "Chiudi senza salvare" — e un
                        // Invio di troppo avrebbe buttato via il modulo.
                        onOpenAutoFocus={(event) => {
                            event.preventDefault();
                            keepEditingButtonRef.current?.focus();
                        }}
                    >
                        <DialogHeader>
                            <DialogTitle className="text-lg font-semibold">Modifiche non salvate</DialogTitle>
                            <DialogDescription>
                                Se chiudi adesso, quello che hai inserito in questa finestra andrà perso.
                            </DialogDescription>
                        </DialogHeader>
                        {/* L'azione consigliata è quella sicura, quindi è lei il pulsante pieno:
                            prima era grigia (`outline`) accanto a un "Chiudi senza salvare" colorato,
                            e a colpo d'occhio sembrava più importante l'azione che butta via il
                            lavoro. Nel markup sta per ultima, come il "Salva" dei moduli: col footer
                            di serie finisce a destra da `sm` in su e in cima sotto `sm` (dove il
                            footer è `flex-col-reverse`), cioè dove l'app mette sempre l'azione
                            principale. */}
                        <DialogFooter className="mt-2">
                            <Button
                                type="button"
                                size="lg"
                                className="text-lg"
                                variant="destructive"
                                onClick={handleDiscard}
                            >
                                Chiudi senza salvare
                            </Button>
                            <Button
                                type="button"
                                size="lg"
                                className="text-lg"
                                ref={keepEditingButtonRef}
                                onClick={() => setIsDiscardConfirmOpen(false)}
                            >
                                Continua a modificare
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </DialogContent>
        </Dialog>
    );
};

/**
 * La larghezza dei dialoghi con nomi di persone o aziende (cliente, collaboratore, tecnico,
 * fornitore, dispositivo del cliente, acquisto). Con quella di serie (`sm:max-w-md`, 28rem) un
 * nome come «Studio Impresa Digitale Società Cooperativa a r.l.» non stava nel campo e scorreva.
 */
export const wideFormDialogClassName = "sm:max-w-2xl";

export default CustomDialog;
