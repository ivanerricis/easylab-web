import { useDocumentTitle } from "@/hooks/useDocumentTitle";
import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import {
    Building2,
    ChevronLeft,
    ChevronRight,
    Database,
    FileDown,
    HardDrive,
    Keyboard,
    ListFilter,
    Mail,
    Palette,
    RefreshCw,
    ScrollText,
    ShieldCheck,
    Tags,
    Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { SettingsSectionSkeleton } from "./settings-skeleton";
import { cn } from "@/lib/utils";
import { useAuth } from "@/components/use-auth";
import StatusBadge from "@/components/status-badge";
import { useSettingsSectionBadges, type SettingsSectionBadges } from "./useSettingsSectionBadges";
import {
    revealSettingsAnchor,
    searchSettings,
    settingsSearchEntries,
    type SettingsSearchEntry,
} from "./settingsSearch";
import SettingsSearchBox from "./settingsSearchBox";

// Una sezione alla volta, caricata quando la si apre: chi entra in Impostazioni per cambiare
// il tema non deve scaricare backup, log, utenti e SMTP, e i non amministratori quelle
// sezioni non le vedono nemmeno. Prima erano tutte nello stesso pacchetto della pagina.
const ThemeSettingsSection = lazy(() => import("@/components/settings/themeSettingsSection"));
const KeyboardSettingsSection = lazy(() => import("@/components/settings/keyboardSettingsSection"));
const ListsSettingsSection = lazy(() => import("@/components/settings/listsSettingsSection"));
const StatusSettingsSection = lazy(() => import("@/components/settings/statusSettingsSection"));
const SecuritySettingsSection = lazy(() => import("@/components/settings/securitySettingsSection"));
const UsersSettingsSection = lazy(() => import("@/components/settings/usersSettingsSection"));
const CompanySettingsPanel = lazy(() => import("@/components/settings/companySettingsPanel"));
const EmailSettingsPanel = lazy(() => import("@/components/settings/emailSettingsPanel"));
const ExportSettingsSection = lazy(() => import("@/components/settings/exportSettingsSection"));
const BackupSettingsPanel = lazy(() => import("@/components/settings/backupSettingsPanel"));
const SystemSettingsPanel = lazy(() => import("@/components/settings/systemSettingsPanel"));
const UpdateSettingsPanel = lazy(() => import("@/components/settings/updateSettingsPanel"));
const LogsSettingsPanel = lazy(() => import("@/components/settings/logsSettingsPanel"));

type SettingsSectionKey =
    | "theme"
    | "keyboard"
    | "lists"
    | "security"
    | "users"
    | "statuses"
    | "company"
    | "email"
    | "export"
    | "backup"
    | "system"
    | "update"
    | "logs";

const settingsSectionKeys: SettingsSectionKey[] = [
    "theme",
    "keyboard",
    "lists",
    "security",
    "users",
    "statuses",
    "company",
    "email",
    "export",
    "backup",
    "system",
    "update",
    "logs",
];

type SettingsGroupKey = "preferences" | "lab" | "system";

// Le categorie seguono chi decide cosa: le proprie preferenze, la configurazione del laboratorio,
// la macchina e i suoi dati. Una categoria senza voci apribili (per un non-admin) sparisce.
const settingsGroups: Array<{ key: SettingsGroupKey; label: string }> = [
    { key: "preferences", label: "Preferenze" },
    { key: "lab", label: "Laboratorio" },
    { key: "system", label: "Dati e sistema" },
];

const settingsSections: Array<{
    key: SettingsSectionKey;
    group: SettingsGroupKey;
    label: string;
    description: string;
    icon: typeof Palette;
}> = [
    {
        key: "theme",
        group: "preferences",
        label: "Tema",
        description: "Modalità, colori e tabelle",
        icon: Palette,
    },
    {
        key: "keyboard",
        group: "preferences",
        label: "Tastiera",
        description: "Scorciatoie a un tasto",
        icon: Keyboard,
    },
    {
        key: "lists",
        group: "preferences",
        label: "Elenchi",
        description: "Filtri con cui si aprono gli elenchi",
        icon: ListFilter,
    },
    {
        key: "security",
        group: "preferences",
        label: "Sicurezza",
        description: "Verifica in due passaggi del tuo account",
        icon: ShieldCheck,
    },
    {
        key: "users",
        group: "lab",
        label: "Utenti",
        description: "Account che possono accedere all'app",
        icon: Users,
    },
    {
        key: "statuses",
        group: "lab",
        label: "Stati e colori",
        description: "Colori di stato di interventi e contratti",
        icon: Tags,
    },
    {
        key: "company",
        group: "lab",
        label: "Azienda",
        description: "Dati e logo del laboratorio su app e PDF",
        icon: Building2,
    },
    {
        key: "email",
        group: "lab",
        label: "Email",
        description: "Configurazione SMTP per l'invio email",
        icon: Mail,
    },
    {
        key: "export",
        group: "system",
        label: "Esportazione",
        description: "Scarica clienti e interventi in CSV",
        icon: FileDown,
    },
    {
        key: "backup",
        group: "system",
        label: "Backup",
        description: "Dump, archivio e ripristino",
        icon: Database,
    },
    {
        key: "system",
        group: "system",
        label: "Sistema",
        description: "Spazio su disco e database",
        icon: HardDrive,
    },
    {
        key: "update",
        group: "system",
        label: "Aggiornamenti",
        description: "Verifica e aggiorna l'applicazione",
        icon: RefreshCw,
    },
    {
        key: "logs",
        group: "system",
        label: "Log",
        description: "Registro delle azioni eseguite",
        icon: ScrollText,
    },
];

const isSettingsSectionKey = (value: string | null): value is SettingsSectionKey =>
    value != null && (settingsSectionKeys as string[]).includes(value);

// Il backend riserva all'amministratore tutto /api/settings tranne la lettura di dati
// azienda e stato del logo: sono operazioni sulla macchina (dump del database, log di
// tutti, credenziali NAS e SMTP, aggiornamento dello stack), non preferenze personali.
// Qui le sezioni corrispondenti vengono nascoste, perché a un non-admin risponderebbero
// solo 403. Al di fuori dell'amministratore resta il tema, che è una scelta di chi guarda.
const adminOnlySections = new Set<SettingsSectionKey>(["users", "company", "email", "backup", "system", "logs"]);

/** Dove si voleva andare quando è comparsa la domanda "Modifiche non salvate". */
type PendingLeave = { type: "section"; section: SettingsSectionKey } | { type: "link"; to: string } | { type: "list" };

/**
 * Il link interno su cui si è cliccato, se è una navigazione che questa pagina deve fermare:
 * clic sinistro senza tasti modificatori (Ctrl/⌘ o Maiusc aprono una scheda o una finestra
 * nuova, e le modifiche qui restano), stessa origine, nessun `target` o `download`. `null` per
 * tutto il resto, che il browser gestisce da sé.
 */
const getInternalLinkTarget = (event: MouseEvent) => {
    if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
    ) {
        return null;
    }

    const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;

    if (!(anchor instanceof HTMLAnchorElement) || anchor.target || anchor.hasAttribute("download")) {
        return null;
    }

    const url = new URL(anchor.href, window.location.href);

    return url.origin === window.location.origin ? `${url.pathname}${url.search}${url.hash}` : null;
};

/** L'etichetta di stato di una voce del menu, se la sezione ne ha una (vedi `useSettingsSectionBadges`). */
const SectionBadge = ({
    badges,
    section,
    className,
}: {
    badges: SettingsSectionBadges;
    section: SettingsSectionKey;
    className?: string;
}) => {
    const badge = (badges as Partial<Record<SettingsSectionKey, SettingsSectionBadges["backup"]>>)[section];

    return badge ? (
        <StatusBadge color={badge.color} className={className}>
            {badge.label}
        </StatusBadge>
    ) : null;
};

const SettingsPage = () => {
    useDocumentTitle("Impostazioni");
    const { user } = useAuth();
    const [searchParams, setSearchParams] = useSearchParams();
    const sectionFromUrl = searchParams.get("section");
    const canOpenSection = (section: SettingsSectionKey) => !adminOnlySections.has(section) || Boolean(user?.isAdmin);
    // Sotto `xl` senza una sezione nell'indirizzo si vede l'elenco delle sezioni; da `xl` in su
    // il menu laterale, con il tema aperto.
    const hasSectionInUrl = isSettingsSectionKey(sectionFromUrl) && canOpenSection(sectionFromUrl);
    const activeSection: SettingsSectionKey = hasSectionInUrl ? sectionFromUrl : "theme";
    const visibleSettingsSections = settingsSections.filter((section) => canOpenSection(section.key));
    const visibleSettingsGroups = settingsGroups
        .map((group) => ({
            ...group,
            sections: visibleSettingsSections.filter((section) => section.group === group.key),
        }))
        .filter((group) => group.sections.length > 0);
    const navigate = useNavigate();
    const location = useLocation();
    // Ricaricati a ogni cambio di sezione e al ritorno all'elenco: vedi `useSettingsSectionBadges`.
    const sectionBadges = useSettingsSectionBadges(Boolean(user?.isAdmin), hasSectionInUrl ? activeSection : "");

    // Azienda, Email e Backup si salvano con un pulsante: finché il modulo è diverso da quanto
    // salvato, la sezione lo dice qui. Prima quello stato serviva solo ad abilitare "Salva", e
    // cambiare sezione, toccare una voce della barra laterale o chiudere la scheda buttava via
    // le modifiche senza chiedere. Le altre sezioni applicano ogni scelta subito, o lavorano in
    // dialoghi che hanno già la loro domanda.
    const [isSectionDirty, setIsSectionDirty] = useState(false);
    const [pendingLeave, setPendingLeave] = useState<PendingLeave | null>(null);
    const keepEditingButtonRef = useRef<HTMLButtonElement>(null);
    // Letti dall'ascoltatore dei clic sul documento, registrato una volta sola.
    const isSectionDirtyRef = useRef(false);
    const currentUrlRef = useRef("");

    useEffect(() => {
        isSectionDirtyRef.current = isSectionDirty;
        currentUrlRef.current = `${location.pathname}${location.search}${location.hash}`;
    });

    const sectionContent: Record<SettingsSectionKey, ReactNode> = {
        theme: <ThemeSettingsSection />,
        keyboard: <KeyboardSettingsSection />,
        lists: <ListsSettingsSection />,
        statuses: <StatusSettingsSection />,
        security: <SecuritySettingsSection />,
        users: <UsersSettingsSection />,
        company: <CompanySettingsPanel onDirtyChange={setIsSectionDirty} />,
        email: <EmailSettingsPanel onDirtyChange={setIsSectionDirty} />,
        export: <ExportSettingsSection />,
        backup: <BackupSettingsPanel onDirtyChange={setIsSectionDirty} />,
        system: <SystemSettingsPanel />,
        update: <UpdateSettingsPanel readOnly={!user?.isAdmin} />,
        logs: <LogsSettingsPanel />,
    };

    // Chiudere o ricaricare la scheda: la domanda è quella nativa del browser, l'unica
    // ammessa in `beforeunload`.
    useEffect(() => {
        if (!isSectionDirty) {
            return;
        }

        const handleBeforeUnload = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };

        window.addEventListener("beforeunload", handleBeforeUnload);
        return () => window.removeEventListener("beforeunload", handleBeforeUnload);
    }, [isSectionDirty]);

    // Le voci della barra laterale (e ogni altro link interno, compreso quello dell'elenco
    // delle scorciatoie) sono `<a>` di React Router: si fermano qui, in cattura sul documento,
    // prima che il loro `onClick` cambi pagina. L'app usa `BrowserRouter`, che non ha
    // `useBlocker` (ce l'hanno solo i router "data"): senza questo si sarebbe dovuto toccare
    // ogni link dell'app. Restano fuori il tasto Indietro del browser e i cambi di pagina
    // fatti in codice (la ricerca globale, l'uscita).
    useEffect(() => {
        const handleClick = (event: MouseEvent) => {
            if (!isSectionDirtyRef.current) {
                return;
            }

            const to = getInternalLinkTarget(event);

            if (to == null || to === currentUrlRef.current) {
                return;
            }

            event.preventDefault();
            event.stopPropagation();
            setPendingLeave({ type: "link", to });
        };

        document.addEventListener("click", handleClick, true);
        return () => document.removeEventListener("click", handleClick, true);
    }, []);

    const showSection = (section: SettingsSectionKey) => {
        setSearchParams(
            (prev) => {
                const next = new URLSearchParams(prev);
                next.set("section", section);
                return next;
            },
            { replace: true }
        );
    };

    const setActiveSection = (section: SettingsSectionKey) => {
        if (section === activeSection) {
            return;
        }

        if (isSectionDirty) {
            setPendingLeave({ type: "section", section });
            return;
        }

        showSection(section);
    };

    // Torna all'elenco (sotto `xl`). Se ci si è arrivati dall'elenco si torna indietro nella
    // cronologia, così il tasto Indietro del telefono e questa freccia fanno la stessa cosa; se la
    // sezione è stata aperta da un link diretto, si toglie la sezione dall'indirizzo.
    const showList = () => {
        if ((location.state as { fromSettingsList?: boolean } | null)?.fromSettingsList) {
            navigate(-1);
            return;
        }

        setSearchParams(
            (prev) => {
                const next = new URLSearchParams(prev);
                next.delete("section");
                return next;
            },
            { replace: true }
        );
    };

    const handleBackToList = () => {
        if (isSectionDirty) {
            setPendingLeave({ type: "list" });
            return;
        }

        showList();
    };

    // La ricerca: una sola casella di stato, mostrata in cima al menu laterale (da `xl`) o
    // all'elenco delle sezioni (sotto). Con una ricerca in corso le voci del menu lasciano il posto
    // ai risultati.
    const [searchQuery, setSearchQuery] = useState("");
    const isSearching = searchQuery.trim().length > 0;
    const sectionLabel = (section: SettingsSectionKey) =>
        settingsSections.find((item) => item.key === section)?.label ?? section;
    const searchResults = searchSettings(
        settingsSearchEntries.filter((entry) => canOpenSection(entry.section)),
        searchQuery,
        sectionLabel
    );

    const openSearchResult = (entry: SettingsSearchEntry<SettingsSectionKey>) => {
        setSearchQuery("");

        if (entry.section !== activeSection || !hasSectionInUrl) {
            // Con modifiche in sospeso vale la stessa domanda del menu; la voce cercata si perde, la
            // sezione no.
            if (isSectionDirty && entry.section !== activeSection) {
                setPendingLeave({ type: "section", section: entry.section });
                return;
            }

            if (hasSectionInUrl) {
                showSection(entry.section);
            } else {
                // Dall'elenco su telefono: un passo nella cronologia, come toccando una sezione.
                navigate({ search: `?section=${entry.section}` }, { state: { fromSettingsList: true } });
            }
        }

        revealSettingsAnchor(entry.anchor);
    };

    const searchBox = (
        <SettingsSearchBox
            query={searchQuery}
            onQueryChange={setSearchQuery}
            results={searchResults}
            sectionLabel={sectionLabel}
            onSelect={openSearchResult}
        />
    );

    const handleDiscard = () => {
        const leave = pendingLeave;
        setPendingLeave(null);
        // Subito, non allo smontaggio del pannello: il `navigate` qui sotto non deve essere
        // fermato di nuovo dall'ascoltatore dei clic.
        setIsSectionDirty(false);
        isSectionDirtyRef.current = false;

        if (leave?.type === "section") {
            showSection(leave.section);
        } else if (leave?.type === "link") {
            navigate(leave.to);
        } else if (leave?.type === "list") {
            showList();
        }
    };

    // Il menu laterale compare solo da `xl`. Sotto, al posto del menu a tendina di prima (non si
    // vedeva quante sezioni ci fossero e servivano due tocchi per cambiare), la pagina è un elenco
    // delle sezioni con la loro descrizione: un tocco apre la sezione, la freccia torna all'elenco.
    // Il cambio resta a `xl` e non a `sm`: la barra laterale dell'app resta aperta da `md` in su, e
    // fra 640 e ~1280px, tolti barra e menu, alla sezione restavano 250–600px. La sezione è un
    // `@container`, così le griglie al suo interno si regolano sullo spazio che hanno davvero.
    // `--scroll-hint-gap` compensa il `gap-4` di questo flex per la sua ombra, ma si eredita: nei
    // contenitori annidati che scorrono (le tabelle delle sezioni) toglieva 16px all'altezza, e
    // Colori di stato e Account scorrevano dentro di sé pur avendo spazio. Lo si azzera sui figli.
    return (
        <div className="relative flex h-full min-h-0 w-full flex-col gap-4 phone-flow overflow-y-auto [--scroll-hint-gap:--spacing(4)] *:[--scroll-hint-gap:0px] max-xl:scroll-hint-y max-sm:h-auto xl:flex-row xl:overflow-visible">
            {/* Le altre pagine hanno il titolo nel PageHeader; qui il titolo visibile è la voce
                attiva del menu, ma chi naviga per intestazioni deve comunque trovare un h1. */}
            <h1 className="sr-only">Impostazioni</h1>

            {hasSectionInUrl ? (
                <div className="flex items-center gap-2 xl:hidden">
                    <Button type="button" variant="ghost" className="-ml-2 gap-1 px-2" onClick={handleBackToList}>
                        <ChevronLeft className="size-5" />
                        Impostazioni
                    </Button>
                    <span aria-hidden="true" className="text-muted-foreground">
                        /
                    </span>
                    <span className="font-semibold">
                        {settingsSections.find((section) => section.key === activeSection)?.label}
                    </span>
                </div>
            ) : (
                // Link e non pulsanti: aprono la sezione aggiungendo un passo alla cronologia, così il
                // tasto Indietro del telefono riporta qui.
                <nav aria-label="Elenco delle impostazioni" className="grid gap-4 xl:hidden">
                    {searchBox}
                    {!isSearching &&
                        visibleSettingsGroups.map((group) => (
                            <div key={group.key} className="grid gap-1.5">
                                <p className="px-1 text-xs font-bold tracking-wider text-foreground/60 uppercase">
                                    {group.label}
                                </p>
                                <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-sm">
                                    {group.sections.map((section) => {
                                        const Icon = section.icon;

                                        return (
                                            <li key={section.key}>
                                                <Link
                                                    to={{ search: `?section=${section.key}` }}
                                                    state={{ fromSettingsList: true }}
                                                    className="flex items-center gap-3 px-4 py-3 transition-colors outline-none hover:bg-muted focus-visible:bg-muted active:bg-muted"
                                                >
                                                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary-text">
                                                        <Icon className="size-5" />
                                                    </span>
                                                    <span className="grid min-w-0 flex-1 gap-0.5">
                                                        <span className="flex flex-wrap items-center gap-2">
                                                            <span className="font-semibold">{section.label}</span>
                                                            <SectionBadge
                                                                badges={sectionBadges}
                                                                section={section.key}
                                                            />
                                                        </span>
                                                        <span className="text-sm text-muted-foreground">
                                                            {section.description}
                                                        </span>
                                                    </span>
                                                    <ChevronRight
                                                        aria-hidden="true"
                                                        className="size-5 shrink-0 text-muted-foreground"
                                                    />
                                                </Link>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))}
                </nav>
            )}

            {/* `self-start` e `max-h-full`: alto quanto le sue voci, non quanto la pagina. Stirato
                dal flex, per chi non è amministratore (due voci) era una card con ~600px vuoti. */}
            <nav
                aria-label="Sezioni delle impostazioni"
                className="hidden max-h-full w-60 shrink-0 self-start overflow-x-hidden overflow-y-auto rounded-xl border bg-card p-2 shadow-sm xl:block"
            >
                <div className="grid gap-3">
                    {searchBox}
                    {!isSearching &&
                        visibleSettingsGroups.map((group) => (
                            <div
                                key={group.key}
                                role="group"
                                aria-labelledby={`settings-group-${group.key}`}
                                className="not-first:border-t not-first:pt-3"
                            >
                                <p
                                    id={`settings-group-${group.key}`}
                                    className="mb-1.5 px-3 text-xs font-bold tracking-wider text-foreground/60 uppercase"
                                >
                                    {group.label}
                                </p>
                                <ul className="grid gap-0.5">
                                    {group.sections.map((section) => {
                                        const Icon = section.icon;
                                        const isActive = activeSection === section.key;

                                        return (
                                            <li key={section.key}>
                                                <button
                                                    type="button"
                                                    title={section.description}
                                                    aria-current={isActive ? "page" : undefined}
                                                    onClick={() => setActiveSection(section.key)}
                                                    className={cn(
                                                        "relative flex w-full cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                                                        isActive &&
                                                            "bg-primary/12 font-semibold text-foreground before:absolute before:top-2 before:bottom-2 before:left-0 before:w-1 before:rounded-(--radius-pill) before:bg-primary hover:bg-primary/16 hover:text-foreground"
                                                    )}
                                                >
                                                    <Icon className="size-4 shrink-0" />
                                                    <span className="min-w-0 truncate">{section.label}</span>
                                                    <SectionBadge
                                                        badges={sectionBadges}
                                                        section={section.key}
                                                        className="ml-auto shrink-0"
                                                    />
                                                </button>
                                            </li>
                                        );
                                    })}
                                </ul>
                            </div>
                        ))}
                </div>
            </nav>

            {/* Niente bordo né sfondo attorno alla sezione: le card delle impostazioni stanno
                direttamente sulla pagina, come le DetailSection delle schede. Prima erano una
                scatola (sezione) nella scatola (card) nella scatola (riquadro). */}
            <section
                className={cn(
                    "@container relative min-w-0 flex-1 xl:overflow-y-auto",
                    !hasSectionInUrl && "max-xl:hidden"
                )}
            >
                {/* `key`: un confine nuovo per ogni sezione mostra subito lo scheletro. Con lo stesso
                    confine il cambio d'indirizzo (una transizione) teneva a schermo la sezione di prima
                    finché la nuova non era scaricata, con il menu che indicava già l'altra. */}
                <Suspense key={activeSection} fallback={<SettingsSectionSkeleton />}>
                    {sectionContent[activeSection]}
                </Suspense>
            </section>

            {/* Stesse parole e stessa disposizione della domanda dei dialoghi (vedi
                `CustomDialog`): il pulsante pieno è quello sicuro, ed è lui ad avere il focus. */}
            <Dialog
                open={pendingLeave != null}
                onOpenChange={(open) => {
                    if (!open) {
                        setPendingLeave(null);
                    }
                }}
            >
                <DialogContent
                    className="border! border-destructive! sm:max-w-lg"
                    showCloseButton={false}
                    onOpenAutoFocus={(event) => {
                        event.preventDefault();
                        keepEditingButtonRef.current?.focus();
                    }}
                >
                    <DialogHeader>
                        <DialogTitle className="text-lg font-semibold">Modifiche non salvate</DialogTitle>
                        <DialogDescription>
                            Se lasci questa sezione adesso, le modifiche che non hai salvato andranno perse.
                        </DialogDescription>
                    </DialogHeader>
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
                            onClick={() => setPendingLeave(null)}
                        >
                            Continua a modificare
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
};

export default SettingsPage;
