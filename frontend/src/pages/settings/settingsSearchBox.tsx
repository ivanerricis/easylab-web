import { useId } from "react";
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import type { SettingsSearchEntry } from "./settingsSearch";

/** La casella di ricerca e i risultati, in cima al menu laterale e all'elenco su telefono. */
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
    const hasQuery = query.trim().length > 0;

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
                    aria-label="Cerca nelle impostazioni"
                    // Corto: nel menu laterale (224px) "Cerca nelle impostazioni" si leggeva troncato.
                    placeholder="Cerca…"
                    autoComplete="off"
                    className="pr-9 pl-9 [&::-webkit-search-cancel-button]:hidden"
                    value={query}
                    onChange={(event) => onQueryChange(event.target.value)}
                    onKeyDown={(event) => {
                        // Invio apre il primo risultato; Esc svuota la casella.
                        if (event.key === "Enter" && results[0]) {
                            event.preventDefault();
                            onSelect(results[0]);
                        } else if (event.key === "Escape" && hasQuery) {
                            event.preventDefault();
                            onQueryChange("");
                        }
                    }}
                />
                {hasQuery ? (
                    <button
                        type="button"
                        aria-label="Svuota la ricerca"
                        className="absolute top-1/2 right-2 flex size-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                        onClick={() => onQueryChange("")}
                    >
                        <X className="size-4" />
                    </button>
                ) : null}
            </div>

            {hasQuery ? (
                results.length > 0 ? (
                    <ul aria-label="Risultati della ricerca" className="grid gap-0.5">
                        {results.map((entry) => (
                            <li key={entry.anchor}>
                                <button
                                    type="button"
                                    className="grid w-full cursor-pointer rounded-lg px-3 py-2 text-left outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50"
                                    onClick={() => onSelect(entry)}
                                >
                                    <span className="text-sm font-medium">{entry.label}</span>
                                    <span className="text-xs text-muted-foreground">{sectionLabel(entry.section)}</span>
                                </button>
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
