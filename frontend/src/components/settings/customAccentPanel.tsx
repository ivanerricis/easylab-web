import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
    analyzeAccent,
    describeRatio,
    formatRatio,
    minTextContrast,
    minUiContrast,
    normalizeHex,
} from "@/lib/colorContrast";

type CustomAccentPanelProps = {
    /** Il colore da cui parte il pannello (quello salvato, o quello della preimpostazione che si lascia). */
    initialHex: string;
    /** Chiamata a ogni colore valido che passa la verifica: è il momento di salvarlo e applicarlo. */
    onChange: (hex: string) => void;
};

/**
 * La riga di una verifica: il rapporto, un giudizio e, se insufficiente, cosa significa. La stringa
 * "insufficiente" non è solo colore: il giudizio è scritto, così non dipende dalla vista dei colori.
 */
const Verdict = ({
    label,
    ratio,
    minimum,
    problem,
}: {
    label: string;
    ratio: number;
    minimum: number;
    problem: string;
}) => {
    const judgement = describeRatio(ratio, minimum);

    return (
        <li className={judgement === "insufficiente" ? "font-medium text-destructive-text" : undefined}>
            {label}: contrasto {formatRatio(ratio)} —{" "}
            {judgement === "insufficiente" ? `${judgement}: ${problem}` : judgement}
        </li>
    );
};

/**
 * La scelta del colore principale a mano: selettore nativo, codice esadecimale, verifica del
 * contrasto (WCAG 2.x). Un colore che non passa non si salva, e se ne
 * propone uno vicino che passa.
 */
const applyEveryMs = 50;

const CustomAccentPanel = ({ initialHex, onChange }: CustomAccentPanelProps) => {
    const [text, setText] = useState(initialHex);
    const hex = normalizeHex(text);
    // Il selettore nativo vuole sempre un valore valido: con un codice a metà resta l'ultimo buono.
    const [lastValidHex, setLastValidHex] = useState(initialHex);
    const shownHex = hex ?? lastValidHex;
    const analysis = useMemo(() => analyzeAccent(shownHex), [shownHex]);

    // Applicare il colore all'app ricalcola lo stile di tutta la pagina (decine di ms), e il
    // selettore nativo manda un evento per ogni movimento mentre si trascina: applicandoli tutti
    // gli aggiornamenti si accodano e il selettore va a scatti. Il pannello si aggiorna subito;
    // l'app riceve al massimo un colore ogni `applyEveryMs`, l'ultimo scelto. Un timer e non
    // requestAnimationFrame, che in una scheda nascosta non scatta e lascerebbe il colore indietro.
    const pendingHex = useRef<string | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const onChangeRef = useRef(onChange);
    useEffect(() => {
        onChangeRef.current = onChange;
    });

    const flush = () => {
        timer.current = null;
        const next = pendingHex.current;
        pendingHex.current = null;

        if (next) {
            onChangeRef.current(next);
        }
    };

    useEffect(
        () => () => {
            if (timer.current !== null) {
                clearTimeout(timer.current);
                flush();
            }
        },
        []
    );

    const update = (value: string) => {
        setText(value);

        const next = normalizeHex(value);

        if (!next) {
            return;
        }

        setLastValidHex(next);

        if (analyzeAccent(next).ok) {
            pendingHex.current = next;
            timer.current ??= setTimeout(flush, applyEveryMs);
        }
    };

    return (
        <div className="grid gap-3 py-3" data-testid="custom-accent-panel">
            <div className="flex flex-wrap items-center gap-2">
                <input
                    type="color"
                    aria-label="Scegli il colore principale"
                    value={shownHex}
                    onChange={(event) => update(event.target.value)}
                    className="h-9 w-12 cursor-pointer rounded-md border border-input bg-card p-1 pointer-coarse:h-11"
                />
                <Input
                    aria-label="Codice colore esadecimale"
                    aria-invalid={hex === null}
                    value={text}
                    onChange={(event) => update(event.target.value)}
                    maxLength={7}
                    spellCheck={false}
                    placeholder="#2a75b9"
                    className="w-32 font-mono"
                />
                {hex === null ? (
                    <span role="alert" className="text-xs text-destructive-text">
                        Scrivi un codice di sei cifre, per esempio #2a75b9.
                    </span>
                ) : null}
            </div>

            <ul aria-label="Verifica del contrasto" className="grid gap-0.5 text-xs text-muted-foreground">
                <Verdict
                    label="Testo sui pulsanti"
                    ratio={analysis.buttonRatio}
                    minimum={minTextContrast}
                    problem="il testo sui pulsanti è difficile da leggere"
                />
                <Verdict
                    label="Sullo sfondo chiaro"
                    ratio={analysis.lightRatio}
                    minimum={minUiContrast}
                    problem="pulsanti e accenti si distinguono male dalla pagina"
                />
                <li>
                    Sullo sfondo scuro: contrasto {formatRatio(analysis.darkRatio)}
                    {analysis.darkAdjusted
                        ? ` — troppo scuro: in tema scuro viene schiarito in automatico (${analysis.darkHex}, ${formatRatio(analysis.darkVariantRatio)})`
                        : ` — ${describeRatio(analysis.darkRatio, minUiContrast)}`}
                </li>
            </ul>

            {!analysis.ok ? (
                <div role="alert" className="grid gap-2 rounded-md border border-destructive/40 p-2 text-xs">
                    <span>
                        Colore non salvato: con questo colore l&apos;interfaccia sarebbe poco leggibile. Scegline un
                        altro
                        {analysis.suggestion ? " o usa quello suggerito." : "."}
                    </span>
                    {analysis.suggestion ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <span
                                aria-hidden="true"
                                className="size-5 rounded-(--radius-pill) border"
                                style={{ backgroundColor: analysis.suggestion }}
                            />
                            <span className="font-mono">{analysis.suggestion}</span>
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => update(analysis.suggestion ?? "")}
                            >
                                Usa colore suggerito
                            </Button>
                        </div>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
};

export default CustomAccentPanel;
