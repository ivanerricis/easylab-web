import { useId, useState } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import { cn } from "@/lib/utils";
import type { SettingsSearchEntry } from "./settingsSearch";

/** Il testo letto dal lettore di schermo: una sola frase, al singolare quando il risultato è uno. */
const resultsAnnouncement = (count: number | null) => {
    if (count === null) {
        return "";
    }

    if (count === 0) {
        return "Nessun risultato";
    }

    return count === 1 ? "1 risultato" : `${count} risultati`;
};

/**
 * La casella di ricerca e i risultati, in cima al menu laterale e all'elenco su telefono.
 *
 * Segue il pattern ARIA "combobox con listbox": il focus resta nella casella, le frecce spostano
 * l'opzione attiva (`aria-activedescendant`) e Invio la apre. Prima i risultati erano pulsanti
 * raggiungibili solo con Tab, e nessuno diceva quanti fossero.
 */
const SettingsSearchBox = <TEntry extends SettingsSearchEntry>({
    query,
    onQueryChange,
    results,
    sectionLabel,
    onSelect,
}: {
    query: string;
    onQueryChange: (query: string) => void;
    results: readonly TEntry[];
    sectionLabel: (section: TEntry["section"]) => string;
    onSelect: (entry: TEntry) => void;
}) => {
    const inputId = useId();
    const listId = useId();
    const hasQuery = query.trim().length > 0;
    // -1 = nessuna opzione scelta con le frecce: Invio apre il primo risultato, come prima.
    // Si azzera a ogni modifica del testo (vedi `changeQuery`), perché l'elenco cambia.
    const [activeIndex, setActiveIndex] = useState(-1);
    // Annunciato con lo stesso ritardo con cui si digita: a ogni lettera i risultati cambiano, e
    // leggerli tutti coprirebbe la voce di chi sta ancora scrivendo.
    const announcedCount = useDebouncedValue(hasQuery ? results.length : null, 400);
    const hasResults = hasQuery && results.length > 0;
    const activeEntry = hasResults && activeIndex >= 0 ? results[Math.min(activeIndex, results.length - 1)] : undefined;
    const optionId = (entry: TEntry) => `${listId}-${entry.anchor}`;

    const changeQuery = (value: string) => {
        setActiveIndex(-1);
        onQueryChange(value);
    };

    const moveActive = (step: 1 | -1) => {
        const last = results.length - 1;

        // Ai capi si ricomincia dall'altra parte, come in una lista di scelta normale.
        setActiveIndex((current) => {
            if (current < 0) {
                return step === 1 ? 0 : last;
            }

            const next = current + step;

            return next > last ? 0 : next < 0 ? last : next;
        });
    };

    return (
        <div className="grid gap-1.5">
            <div className="relative">
                <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                    id={inputId}
                    type="search"
                    role="combobox"
                    aria-label="Cerca nelle impostazioni"
                    aria-expanded={hasResults}
                    aria-controls={hasResults ? listId : undefined}
                    aria-autocomplete="list"
                    aria-activedescendant={activeEntry ? optionId(activeEntry) : undefined}
                    // Corto: nel menu laterale (224px) "Cerca nelle impostazioni" si leggeva troncato.
                    placeholder="Cerca…"
                    autoComplete="off"
                    className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
                    value={query}
                    onChange={(event) => changeQuery(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "ArrowDown" && hasResults) {
                            event.preventDefault();
                            moveActive(1);
                        } else if (event.key === "ArrowUp" && hasResults) {
                            event.preventDefault();
                            moveActive(-1);
                        } else if (event.key === "Enter" && hasResults) {
                            // Invio apre l'opzione attiva, o il primo risultato se non si è usata la freccia.
                            event.preventDefault();
                            onSelect(activeEntry ?? results[0]);
                        } else if (event.key === "Escape" && hasQuery) {
                            event.preventDefault();
                            changeQuery("");
                        }
                    }}
                />
                {hasQuery ? (
                    <button
                        type="button"
                        aria-label="Svuota la ricerca"
                        className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => changeQuery("")}
                    >
                        <X className="size-4" />
                    </button>
                ) : null}
            </div>

            {/* Sempre nel documento (anche vuoto): un'area live aggiunta insieme al testo
                spesso non viene letta dai lettori di schermo. */}
            <div role="status" aria-live="polite" className="sr-only">
                {resultsAnnouncement(announcedCount)}
            </div>

            {hasQuery ? (
                hasResults ? (
                    <ul id={listId} role="listbox" aria-label="Risultati della ricerca" className="grid gap-0.5">
                        {results.map((entry, index) => (
                            <li
                                key={entry.anchor}
                                id={optionId(entry)}
                                role="option"
                                aria-selected={index === activeIndex}
                                className={cn(
                                    "grid cursor-pointer rounded-lg px-3 py-2 text-left hover:bg-muted",
                                    index === activeIndex && "bg-muted ring-3 ring-ring/50"
                                )}
                                // Il focus resta nella casella: senza questo il clic lo porterebbe via.
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => onSelect(entry)}
                            >
                                <span className="text-sm font-medium">{entry.label}</span>
                                <span className="text-xs text-muted-foreground">{sectionLabel(entry.section)}</span>
                            </li>
                        ))}
                    </ul>
                ) : (
                    <p className="px-3 py-2 text-sm text-muted-foreground">Nessuna impostazione trovata.</p>
                )
            ) : null}
        </div>
    );
};

export default SettingsSearchBox;
