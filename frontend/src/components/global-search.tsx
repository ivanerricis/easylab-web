import {
    Command,
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandLoading,
    CommandSeparator,
    CommandShortcut,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { useDebouncedValue } from "@/hooks/useDebouncedValue";
import {
    getApiErrorMessage,
    getApiErrorStatus,
    getContract,
    getIntervention,
    listContracts,
    listCustomerDevices,
    listCustomers,
    listInterventions,
    listProviders,
} from "@/lib/api";
import { searchCustomerFiles, type CustomerFileSearchResult } from "@/lib/api/customerFiles";
import { formatContractStatus, formatContractType, formatDeviceNames } from "@/lib/contracts";
import { isSearchable, parseGlobalQuery } from "@/lib/globalSearchQuery";
import { entityPaths } from "@/lib/entityPaths";
import { formatInterventionState, formatInterventionType } from "@/lib/interventions";
import { formatDate, isMacLike, modifierKey } from "@/lib/utils";
import Kbd from "@/components/ui/kbd";
import type { ContractDto, CustomerDeviceDto, CustomerDto, InterventionDto, ProviderDto } from "@/types/dtos";
import {
    BookUser,
    Boxes,
    Bug,
    Building2,
    File,
    FileSignature,
    HardHat,
    LayoutDashboard,
    MonitorSmartphone,
    Search,
    Settings,
    ShoppingCart,
    User,
    Users,
    Wallet,
    Wrench,
    X,
    type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { formatCustomerName } from "@/lib/customers";
import { customerDeviceTypeLabels } from "@/lib/customerDevices";

/** Quanti risultati per gruppo: è una scorciatoia, non un elenco. Per il resto c'è "Vedi tutti". */
const resultsPerGroup = 5;

type SearchResults = {
    /** La ricerca a cui questi risultati rispondono: vedi `isSearching` più sotto. */
    query: string;
    customers: CustomerDto[];
    interventions: InterventionRow[];
    contracts: ContractDto[];
    customerDevices: CustomerDeviceDto[];
    files: CustomerFileSearchResult[];
    providers: ProviderDto[];
};

type ResultGroup = Exclude<keyof SearchResults, "query">;

/** I gruppi nell'ordine in cui si chiedono; quello a schermo lo decide il JSX più sotto. */
const resultGroups: ResultGroup[] = [
    "customers",
    "interventions",
    "contracts",
    "customerDevices",
    "files",
    "providers",
];

/** Quello che serve alle righe: la lista e il dettaglio lo danno con nomi diversi, qui si uniscono. */
type InterventionRow = Pick<InterventionDto, "id" | "customer" | "type" | "settlement" | "interventionDate">;

const pages: { label: string; path: string; icon: LucideIcon }[] = [
    { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
    { label: "Interventi", path: "/interventions", icon: HardHat },
    { label: "Clienti", path: "/clients", icon: Users },
    { label: "Collaboratori", path: "/collaborators", icon: BookUser },
    { label: "Tecnici esterni", path: "/technicians", icon: Wrench },
    { label: "Contratti", path: "/contracts", icon: FileSignature },
    { label: "Fornitori", path: "/providers", icon: Building2 },
    { label: "Modelli", path: "/devices", icon: Boxes },
    { label: "Dispositivi", path: "/customer-devices", icon: MonitorSmartphone },
    { label: "Difetti", path: "/issues", icon: Bug },
    { label: "Cassa", path: "/cash", icon: Wallet },
    { label: "Da acquistare", path: "/purchases", icon: ShoppingCart },
    { label: "Impostazioni", path: "/settings", icon: Settings },
];

const normalize = (value: string) =>
    value
        .normalize("NFKD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();

/**
 * Sopra un dialogo la ricerca non si apre: scegliere un risultato cambia pagina, e il modulo in
 * compilazione andava perso senza la domanda sulle modifiche non salvate.
 */
const hasOpenDialog = () => document.querySelector('[data-slot="dialog-content"][data-state="open"]') != null;

const shortcutLabel = `${modifierKey} K`;

const customerName = (customer: CustomerDto) => formatCustomerName(customer);

/**
 * La ricerca globale: una casella sola per clienti, interventi (laboratorio compreso), contratti,
 * dispositivi dei clienti, file dei clienti e fornitori, più le pagine dell'app. Si apre dal pulsante nell'intestazione o con Ctrl+K (⌘K su Mac).
 *
 * Prima per trovare qualcosa bisognava sapere in quale sezione stava: il cliente si
 * cercava da Clienti, e il numero scritto su una ricevuta non si poteva digitare da nessuna
 * parte senza prima scegliere la pagina.
 *
 * I risultati arrivano dalle stesse ricerche delle liste (le stesse regole, compreso il
 * numero esatto), una richiesta per gruppo in parallelo con pochi risultati ciascuna. "Vedi tutti"
 * porta alla lista con la ricerca già scritta, grazie a `?q=` (vedi `useListUrlState`).
 */
const GlobalSearch = () => {
    const navigate = useNavigate();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const trimmedQuery = useDebouncedValue(query.trim(), 250);
    const [results, setResults] = useState<SearchResults | null>(null);

    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === "k") {
                // Ctrl+K nel browser porta alla barra di ricerca: qui la scorciatoia è nostra.
                event.preventDefault();
                setOpen((current) => !current && !hasOpenDialog());
            }
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    const parsedQuery = parseGlobalQuery(trimmedQuery);
    const shouldSearch = open && isSearchable(parsedQuery);

    useEffect(() => {
        if (!shouldSearch) {
            return;
        }

        // Scrivendo, la ricerca precedente è superata: annullarla ferma anche la query sul
        // server, come fanno le liste (vedi `usePaginatedRows`).
        const controller = new AbortController();
        const { scope, text: search, exact, exactId } = parseGlobalQuery(trimmedQuery);
        const common = { page: 1, pageSize: resultsPerGroup, search, signal: controller.signal };

        // `#123`: il record con quel numero, preso per id. Un 404 è "non esiste", cioè un gruppo
        // vuoto; ogni altro errore è un gruppo che non risponde, come per la ricerca di testo.
        const findById = async <T, R>(get: (id: number, signal: AbortSignal) => Promise<T>, toRow: (item: T) => R) => {
            if (exactId == null) {
                return [];
            }

            try {
                return [toRow(await get(exactId, controller.signal))];
            } catch (error) {
                if (getApiErrorStatus(error) === 404) {
                    return [];
                }

                throw error;
            }
        };

        // Clienti, dispositivi e fornitori solo senza `#`: il cancelletto è per i numeri scritti
        // su ricevute e contratti. Per nome e non per posizione, perché i gruppi chiesti cambiano.
        const everywhere = scope === "all";
        const requests: { [Group in ResultGroup]?: Promise<SearchResults[Group]> } = {
            customers: everywhere ? listCustomers(common).then((page) => page.items) : undefined,
            interventions: exact
                ? findById(getIntervention, (intervention) => ({
                      id: intervention.id,
                      customer: intervention.customerName ?? "",
                      type: intervention.type,
                      settlement: intervention.settlement,
                      interventionDate: intervention.interventionDate,
                  }))
                : listInterventions({ ...common, status: "all" }).then((page) => page.items),
            contracts: exact
                ? findById(getContract, (contract) => contract)
                : listContracts(common).then((page) => page.items),
            customerDevices: everywhere ? listCustomerDevices(common).then((page) => page.items) : undefined,
            // Per nome di file, in tutti i clienti: la pagina dei file non c'è, quindi niente "Vedi tutti".
            files: everywhere
                ? searchCustomerFiles({ search, pageSize: resultsPerGroup, signal: controller.signal })
                : undefined,
            providers: everywhere ? listProviders(common).then((page) => page.items) : undefined,
        };
        const askedGroups = resultGroups.filter((group) => requests[group] != null);

        void Promise.allSettled(askedGroups.map((group) => requests[group])).then((settled) => {
            if (controller.signal.aborted) {
                return;
            }

            // Un gruppo che non risponde non deve svuotare gli altri: si mostra quello che c'è,
            // e si avvisa solo se non è arrivato niente.
            const failed = settled.filter((result) => result.status === "rejected");

            if (failed.length === settled.length) {
                toast.error(getApiErrorMessage(failed[0].reason, "Impossibile completare la ricerca"));
            }

            const rowsOf = <Group extends ResultGroup>(group: Group) => {
                const result = settled[askedGroups.indexOf(group)];
                return (result?.status === "fulfilled" ? result.value : []) as SearchResults[Group];
            };

            setResults({
                query: trimmedQuery,
                customers: rowsOf("customers"),
                interventions: rowsOf("interventions"),
                contracts: rowsOf("contracts"),
                customerDevices: rowsOf("customerDevices"),
                files: rowsOf("files"),
                providers: rowsOf("providers"),
            });
        });

        return () => controller.abort();
    }, [shouldSearch, trimmedQuery]);

    // Sono risultati validi solo quelli della ricerca scritta adesso: così una risposta vecchia
    // non resta a schermo sotto un testo che non c'entra più, e lo stato "sto cercando" non
    // ha bisogno di una variabile a parte.
    const currentResults = shouldSearch && results?.query === trimmedQuery ? results : null;
    const isSearching = shouldSearch && currentResults == null;

    const normalizedQuery = normalize(query.trim());
    // Con "#" le pagine non c'entrano (nessun nome di pagina è un numero): fuori, non per caso.
    const matchingPages =
        parsedQuery.scope === "numbered"
            ? []
            : normalizedQuery === ""
              ? pages
              : pages.filter((page) => normalize(page.label).includes(normalizedQuery));

    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen);

        if (!nextOpen) {
            setQuery("");
        }
    };

    const go = (path: string) => {
        handleOpenChange(false);
        navigate(path);
    };

    const searchParam = encodeURIComponent(parsedQuery.text);
    // "Vedi tutti" apre la lista con `?q=`, che cerca anche nel testo: con il numero esatto
    // mostrerebbe proprio le corrispondenze che "#123" voleva evitare.
    const showSeeAll = !parsedQuery.exact;
    const hasAnyResult = currentResults != null && resultGroups.some((group) => currentResults[group].length > 0);

    return (
        <>
            <Button
                variant="outline"
                size="icon-lg"
                className="sm:w-auto sm:justify-start sm:gap-2 sm:px-3 sm:text-muted-foreground"
                onClick={() => setOpen(true)}
                aria-label="Cerca in clienti, interventi, contratti, dispositivi, file, fornitori e pagine"
                aria-keyshortcuts={isMacLike ? "Meta+K" : "Control+K"}
            >
                <Search className="size-5" />
                <span className="hidden sm:inline">Cerca…</span>
                <Kbd className="hidden py-0 sm:inline">{shortcutLabel}</Kbd>
            </Button>

            <CommandDialog
                open={open}
                onOpenChange={handleOpenChange}
                title="Ricerca"
                description="Cerca clienti, interventi, contratti, dispositivi, file e fornitori, o vai a una pagina."
                className="sm:max-w-xl"
            >
                {/* Il filtro di cmdk resta spento: i risultati li sceglie già il server, e
                    filtrarli di nuovo qui nasconderebbe quelli trovati per numero o telefono. */}
                <Command shouldFilter={false} loop label="Ricerca globale">
                    <CommandInput
                        value={query}
                        onValueChange={setQuery}
                        placeholder="Cliente, telefono, numero di intervento…"
                        // Su telefono la ricerca non aveva modo visibile di chiudersi: niente Esc
                        // su una tastiera virtuale, e il velo attorno è una striscia sottile. La X
                        // sta nella riga del campo, dopo il testo, invece che nell'angolo del
                        // dialogo dove coprirebbe l'input alto 48px. Da `sm` c'è Esc, come prima.
                        endAdornment={
                            <DialogClose asChild>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon-sm"
                                    className="-mr-1 text-muted-foreground sm:hidden"
                                    aria-label="Chiudi la ricerca"
                                >
                                    <X className="size-5" />
                                </Button>
                            </DialogClose>
                        }
                    />
                    <CommandList>
                        {isSearching ? <CommandLoading>Ricerca in corso…</CommandLoading> : null}

                        {!isSearching && matchingPages.length === 0 && !hasAnyResult ? (
                            <CommandEmpty>
                                {isSearchable(parsedQuery)
                                    ? `Nessun risultato per "${trimmedQuery}".`
                                    : parsedQuery.scope === "numbered"
                                      ? "Dopo il # scrivi un numero, o almeno due lettere."
                                      : "Scrivi almeno due lettere, o un numero."}
                            </CommandEmpty>
                        ) : null}

                        {currentResults && currentResults.customers.length > 0 ? (
                            <CommandGroup heading="Clienti">
                                {currentResults.customers.map((customer) => (
                                    <CommandItem
                                        key={customer.id}
                                        value={`customer-${customer.id}`}
                                        onSelect={() => go(entityPaths.customer(customer.id))}
                                    >
                                        <User />
                                        <span className="truncate">{customerName(customer)}</span>
                                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                                            {customer.phoneNumber ?? customer.phoneNumberSecondary ?? ""}
                                        </span>
                                    </CommandItem>
                                ))}
                                {showSeeAll ? (
                                    <CommandItem
                                        value="customers-all"
                                        onSelect={() => go(`/clients?q=${searchParam}`)}
                                        className="text-primary"
                                    >
                                        <Search className="text-primary" />
                                        Vedi tutti i clienti trovati
                                    </CommandItem>
                                ) : null}
                            </CommandGroup>
                        ) : null}

                        {currentResults && currentResults.interventions.length > 0 ? (
                            <CommandGroup heading="Interventi">
                                {currentResults.interventions.map((intervention) => (
                                    <CommandItem
                                        key={intervention.id}
                                        value={`intervention-${intervention.id}`}
                                        onSelect={() => go(entityPaths.intervention(intervention.id))}
                                    >
                                        <HardHat />
                                        <div className="flex min-w-0 flex-col">
                                            <span className="truncate">
                                                <span className="font-medium tabular-nums">#{intervention.id}</span> ·{" "}
                                                {intervention.customer}
                                            </span>
                                            <span className="truncate text-xs text-muted-foreground">
                                                {formatInterventionType(intervention.type)}
                                                {` · ${formatDate(intervention.interventionDate)}`}
                                            </span>
                                        </div>
                                        <CommandShortcut className="tracking-normal">
                                            {formatInterventionState(intervention)}
                                        </CommandShortcut>
                                    </CommandItem>
                                ))}
                                {showSeeAll ? (
                                    <CommandItem
                                        value="interventions-all"
                                        onSelect={() => go(`/interventions?q=${searchParam}`)}
                                        className="text-primary"
                                    >
                                        <Search className="text-primary" />
                                        Vedi tutti gli interventi trovati
                                    </CommandItem>
                                ) : null}
                            </CommandGroup>
                        ) : null}

                        {/* Dopo gli interventi: i primi tre gruppi restano dove chi usa già la
                            ricerca li cerca, e i contratti sono la consultazione meno frequente. */}
                        {currentResults && currentResults.contracts.length > 0 ? (
                            <CommandGroup heading="Contratti">
                                {currentResults.contracts.map((contract) => (
                                    <CommandItem
                                        key={contract.id}
                                        value={`contract-${contract.id}`}
                                        onSelect={() => go(entityPaths.contract(contract.id))}
                                    >
                                        <FileSignature />
                                        <div className="flex min-w-0 flex-col">
                                            <span className="truncate">
                                                <span className="font-medium tabular-nums">#{contract.id}</span> ·{" "}
                                                {contract.customerName}
                                            </span>
                                            <span className="truncate text-xs text-muted-foreground">
                                                {contract.devices.length > 0
                                                    ? `${formatDeviceNames(contract.devices)} · `
                                                    : ""}
                                                {formatContractType(contract.type)}
                                            </span>
                                        </div>
                                        <CommandShortcut className="tracking-normal">
                                            {formatContractStatus(contract.effectiveStatus)}
                                        </CommandShortcut>
                                    </CommandItem>
                                ))}
                                {showSeeAll ? (
                                    <CommandItem
                                        value="contracts-all"
                                        onSelect={() => go(`/contracts?q=${searchParam}`)}
                                        className="text-primary"
                                    >
                                        <Search className="text-primary" />
                                        Vedi tutti i contratti trovati
                                    </CommandItem>
                                ) : null}
                            </CommandGroup>
                        ) : null}

                        {/* Dispositivi e fornitori in fondo: si cercano più di rado. Un dispositivo non
                            ha una scheda sua, e porta al cliente come «Apri cliente» della sua pagina. */}
                        {currentResults && currentResults.customerDevices.length > 0 ? (
                            <CommandGroup heading="Dispositivi">
                                {currentResults.customerDevices.map((device) => (
                                    <CommandItem
                                        key={device.id}
                                        value={`customer-device-${device.id}`}
                                        onSelect={() => go(entityPaths.customer(device.customerId))}
                                    >
                                        <MonitorSmartphone />
                                        <div className="flex min-w-0 flex-col">
                                            <span className="truncate">
                                                {device.name}
                                                {device.customerName ? ` · ${device.customerName}` : ""}
                                            </span>
                                            <span className="truncate text-xs text-muted-foreground">
                                                {customerDeviceTypeLabels[device.type]}
                                                {device.model ? ` · ${device.model}` : ""}
                                                {device.serialNumber ? ` · S/N ${device.serialNumber}` : ""}
                                            </span>
                                        </div>
                                    </CommandItem>
                                ))}
                                {showSeeAll ? (
                                    <CommandItem
                                        value="customer-devices-all"
                                        onSelect={() => go(`/customer-devices?q=${searchParam}`)}
                                        className="text-primary"
                                    >
                                        <Search className="text-primary" />
                                        Vedi tutti i dispositivi trovati
                                    </CommandItem>
                                ) : null}
                            </CommandGroup>
                        ) : null}

                        {/* Un file porta al tab File del suo cliente, già nella sua cartella. */}
                        {currentResults && currentResults.files.length > 0 ? (
                            <CommandGroup heading="File">
                                {currentResults.files.map((file) => (
                                    <CommandItem
                                        key={file.id}
                                        value={`customer-file-${file.id}`}
                                        onSelect={() => go(entityPaths.customerFiles(file.customerId, file.folderId))}
                                    >
                                        <File />
                                        <div className="flex min-w-0 flex-col">
                                            <span className="truncate">{file.fileName}</span>
                                            <span className="truncate text-xs text-muted-foreground">
                                                {file.customerName ?? ""}
                                                {file.folderName ? ` · ${file.folderName}` : ""}
                                            </span>
                                        </div>
                                        <CommandShortcut className="tracking-normal">
                                            {formatDate(file.uploadedAt)}
                                        </CommandShortcut>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                        ) : null}

                        {currentResults && currentResults.providers.length > 0 ? (
                            <CommandGroup heading="Fornitori">
                                {currentResults.providers.map((provider) => (
                                    <CommandItem
                                        key={provider.id}
                                        value={`provider-${provider.id}`}
                                        onSelect={() => go(entityPaths.provider(provider.id))}
                                    >
                                        <Building2 />
                                        <span className="truncate">{provider.providerName}</span>
                                        <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                                            {provider.phoneNumber}
                                        </span>
                                    </CommandItem>
                                ))}
                                {showSeeAll ? (
                                    <CommandItem
                                        value="providers-all"
                                        onSelect={() => go(`/providers?q=${searchParam}`)}
                                        className="text-primary"
                                    >
                                        <Search className="text-primary" />
                                        Vedi tutti i fornitori trovati
                                    </CommandItem>
                                ) : null}
                            </CommandGroup>
                        ) : null}

                        {query.trim() === "" ? (
                            <p className="px-2 pt-3 pb-1 text-xs text-muted-foreground">
                                Digita # e un numero per trovare un intervento o un contratto.
                            </p>
                        ) : null}

                        {matchingPages.length > 0 ? (
                            <>
                                {hasAnyResult ? <CommandSeparator /> : null}
                                <CommandGroup heading="Vai a">
                                    {matchingPages.map((page) => (
                                        <CommandItem
                                            key={page.path}
                                            value={`page-${page.path}`}
                                            onSelect={() => go(page.path)}
                                        >
                                            <page.icon />
                                            {page.label}
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            </>
                        ) : null}
                    </CommandList>
                </Command>
            </CommandDialog>
        </>
    );
};

export default GlobalSearch;
