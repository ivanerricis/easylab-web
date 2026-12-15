import { brandName, brandSubtitle } from "@/lib/brand";
import BrandLogo from "@/components/brand-logo";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarMenuSub,
    SidebarMenuSubButton,
    SidebarMenuSubItem,
    useSidebar,
} from "@/components/ui/sidebar";
import { safeStorage } from "@/lib/safeStorage";
import { cn } from "@/lib/utils";
import {
    BookOpen,
    BookUser,
    Bug,
    Building2,
    ChevronRight,
    Database,
    ExternalLink,
    FileSignature,
    HardHat,
    Laptop,
    LayoutDashboard,
    MonitorSmartphone,
    Settings,
    ShoppingCart,
    Users,
    Wallet,
    Wrench,
    type LucideIcon,
} from "lucide-react";
import { Collapsible } from "radix-ui";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

// La guida per chi usa l'app, non la home del sito: la parte tecnica (server, backup) è per gli amministratori.
const DOCS_URL = "https://ivanerricis.github.io/easylab-web/guida/";

type SidebarItem = {
    label: string;
    path: string;
    icon: LucideIcon;
};

/** Un gruppo richiudibile: le sue voci stanno sotto un'unica voce, come «Contratti» o «Anagrafiche». */
type SidebarGroupDef = {
    /** Identifica il gruppo nella memoria dello stato aperto/chiuso. */
    key: string;
    label: string;
    icon: LucideIcon;
    items: SidebarItem[];
};

const isSidebarGroupDef = (entry: SidebarItem | SidebarGroupDef): entry is SidebarGroupDef => "items" in entry;

// Voci dirette per ciò che si usa ogni giorno, due gruppi per il resto (variante «misto»).
const sidebarEntries: (SidebarItem | SidebarGroupDef)[] = [
    { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
    { label: "Interventi", path: "/interventions", icon: HardHat },
    { label: "Clienti", path: "/clients", icon: Users },
    {
        key: "contracts",
        label: "Contratti",
        icon: FileSignature,
        items: [
            { label: "Contratti", path: "/contracts", icon: FileSignature },
            { label: "Fornitori", path: "/providers", icon: Building2 },
        ],
    },
    {
        key: "directories",
        label: "Anagrafiche",
        icon: Database,
        items: [
            { label: "Dispositivi clienti", path: "/customer-devices", icon: MonitorSmartphone },
            { label: "Collaboratori", path: "/collaborators", icon: BookUser },
            { label: "Tecnici esterni", path: "/technicians", icon: Wrench },
            { label: "Dispositivi", path: "/devices", icon: Laptop },
            { label: "Difetti", path: "/issues", icon: Bug },
        ],
    },
];

const cashItem: SidebarItem = { label: "Cassa", path: "/cash", icon: Wallet };
const purchasesItem: SidebarItem = { label: "Da acquistare", path: "/purchases", icon: ShoppingCart };

const isPathActive = (pathname: string, itemPath: string) => {
    if (pathname === itemPath) {
        return true;
    }

    return pathname.startsWith(`${itemPath}/`);
};

// Righe da 40px con testo 15px e icone 20px: un gradino sopra la scala base di
// `sidebarMenuButtonVariants` (14px/18px), che a 36px risultava un po' piccola per la voce di
// navigazione principale. Resta comunque ben sotto i vecchi 48px con testo a 18px, che facevano
// pesare la barra più del contenuto. Nella modalità a sole icone il riquadro è di 32px, quindi lì
// l'icona torna a 18px. Lo stile della voce aperta viene da `isActive` nel componente.
const menuButtonClassName =
    "h-10 pointer-coarse:h-11 text-[0.9375rem] [&_svg]:size-5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:[&_svg]:size-4.5";

const groupStorageKey = (key: string) => `sidebar-group-${key}`;

/** Lo stato aperto/chiuso ricordato per il gruppo; senza memoria (o con l'accesso negato) è chiuso. */
const readStoredOpen = (key: string) => safeStorage.get(groupStorageKey(key)) === "open";

/**
 * Un gruppo richiudibile. Si apre da solo quando contiene la pagina attiva (a ogni cambio di pagina
 * dentro il gruppo, non solo al primo render) e ricorda in localStorage l'ultima scelta fatta a mano.
 * Con la barra ridotta a icone non c'è spazio per le voci: il gruppo apre un menu a lato.
 */
const SidebarGroupMenu = ({
    group,
    pathname,
    onNavigate,
}: {
    group: SidebarGroupDef;
    pathname: string;
    onNavigate: () => void;
}) => {
    const { state, isMobile } = useSidebar();
    const containsActive = group.items.some((item) => isPathActive(pathname, item.path));
    const [isOpen, setIsOpen] = useState(() => containsActive || readStoredOpen(group.key));
    // Aggiustamento dello stato durante il render (non in un effetto): arrivando su una pagina del
    // gruppo, anche da un link esterno o dalla ricerca, il gruppo si apre.
    const [wasActive, setWasActive] = useState(containsActive);

    if (containsActive !== wasActive) {
        setWasActive(containsActive);

        if (containsActive) {
            setIsOpen(true);
        }
    }

    const Icon = group.icon;
    const isIconOnly = state === "collapsed" && !isMobile;

    if (isIconOnly) {
        return (
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <SidebarMenuButton
                            tooltip={group.label}
                            isActive={containsActive}
                            className={menuButtonClassName}
                        >
                            <Icon />
                            <span className="sr-only">{group.label}</span>
                        </SidebarMenuButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent side="right" align="start" className="w-auto min-w-44">
                        <DropdownMenuLabel className="text-muted-foreground">{group.label}</DropdownMenuLabel>
                        {group.items.map((item) => {
                            const ItemIcon = item.icon;
                            const active = isPathActive(pathname, item.path);

                            return (
                                <DropdownMenuItem key={item.path} asChild>
                                    <Link to={item.path} aria-current={active ? "page" : undefined}>
                                        <ItemIcon />
                                        {item.label}
                                    </Link>
                                </DropdownMenuItem>
                            );
                        })}
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        );
    }

    const handleOpenChange = (open: boolean) => {
        setIsOpen(open);
        safeStorage.set(groupStorageKey(group.key), open ? "open" : "closed");
    };

    return (
        <Collapsible.Root asChild open={isOpen} onOpenChange={handleOpenChange}>
            <SidebarMenuItem>
                <Collapsible.Trigger asChild>
                    {/* Chiuso, il gruppo con la pagina attiva dentro si evidenzia come una voce. */}
                    <SidebarMenuButton isActive={containsActive && !isOpen} className={menuButtonClassName}>
                        <Icon />
                        <span>{group.label}</span>
                        <ChevronRight
                            aria-hidden="true"
                            className={cn("ml-auto size-4! transition-transform", isOpen && "rotate-90")}
                        />
                    </SidebarMenuButton>
                </Collapsible.Trigger>
                <Collapsible.Content>
                    <SidebarMenuSub>
                        {group.items.map((item) => {
                            const ItemIcon = item.icon;
                            const active = isPathActive(pathname, item.path);

                            return (
                                <SidebarMenuSubItem key={item.path}>
                                    <SidebarMenuSubButton asChild isActive={active}>
                                        <Link
                                            to={item.path}
                                            onClick={onNavigate}
                                            aria-current={active ? "page" : undefined}
                                        >
                                            <ItemIcon />
                                            <span>{item.label}</span>
                                        </Link>
                                    </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                            );
                        })}
                    </SidebarMenuSub>
                </Collapsible.Content>
            </SidebarMenuItem>
        </Collapsible.Root>
    );
};

/**
 * Le voci sono link (`<a>` tramite `Link`), non pulsanti che chiamano `navigate`: così si
 * possono aprire in un'altra scheda con Ctrl+clic o con la rotella, e copiarne l'indirizzo.
 * Un clic normale resta una navigazione interna. `aria-current="page"` dice a uno screen
 * reader quale voce è quella aperta, che finora si capiva solo dal colore.
 */
const MainSidebar = () => {
    const { pathname } = useLocation();
    const { setOpenMobile } = useSidebar();
    const isSettingsActive = pathname.startsWith("/settings");
    const isCashActive = isPathActive(pathname, cashItem.path);
    const isPurchasesActive = isPathActive(pathname, purchasesItem.path);

    // Su mobile la barra è un pannello sopra la pagina: scelta una voce, si chiude.
    const closeMobile = () => setOpenMobile(false);

    return (
        <Sidebar collapsible="icon">
            {/* Stessa altezza dell'intestazione della pagina (`h-13` in MainLayout): sono
                affiancate e i due bordi inferiori devono risultare sulla stessa linea. */}
            <SidebarHeader className="h-13 justify-center border-b border-sidebar-border px-3 py-0 group-data-[collapsible=icon]:px-2">
                <SidebarMenuItem className="flex items-center gap-2 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:gap-0">
                    <div className="flex size-8 items-center justify-center overflow-hidden rounded-sm border border-sidebar-border bg-background group-data-[collapsible=icon]:size-9">
                        <BrandLogo alt="Logo laboratorio" className="object-cover" />
                    </div>

                    <div className="grid leading-tight group-data-[collapsible=icon]:hidden">
                        <span className="text-sm font-semibold text-sidebar-foreground">{brandName}</span>
                        <span className="text-xs text-sidebar-foreground/70">{brandSubtitle}</span>
                    </div>
                </SidebarMenuItem>
            </SidebarHeader>

            <SidebarContent className="p-2">
                <SidebarMenu className="gap-0.5">
                    {sidebarEntries.map((entry) => {
                        if (isSidebarGroupDef(entry)) {
                            return (
                                <SidebarGroupMenu
                                    key={entry.key}
                                    group={entry}
                                    pathname={pathname}
                                    onNavigate={closeMobile}
                                />
                            );
                        }

                        const Icon = entry.icon;
                        const active = isPathActive(pathname, entry.path);

                        return (
                            <SidebarMenuItem key={entry.path}>
                                <SidebarMenuButton
                                    asChild
                                    tooltip={entry.label}
                                    isActive={active}
                                    className={menuButtonClassName}
                                >
                                    <Link
                                        to={entry.path}
                                        onClick={closeMobile}
                                        aria-current={active ? "page" : undefined}
                                    >
                                        <Icon />
                                        <span className="group-data-[collapsible=icon]:hidden">{entry.label}</span>
                                    </Link>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        );
                    })}
                </SidebarMenu>
            </SidebarContent>

            <SidebarFooter className="border-t border-sidebar-border p-2">
                <SidebarMenu className="gap-0.5">
                    <SidebarMenuItem>
                        <SidebarMenuButton
                            asChild
                            tooltip={cashItem.label}
                            isActive={isCashActive}
                            className={menuButtonClassName}
                        >
                            <Link
                                to={cashItem.path}
                                onClick={closeMobile}
                                aria-current={isCashActive ? "page" : undefined}
                            >
                                <cashItem.icon />
                                <span className="group-data-[collapsible=icon]:hidden">{cashItem.label}</span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>

                    <SidebarMenuItem>
                        <SidebarMenuButton
                            asChild
                            tooltip={purchasesItem.label}
                            isActive={isPurchasesActive}
                            className={menuButtonClassName}
                        >
                            <Link
                                to={purchasesItem.path}
                                onClick={closeMobile}
                                aria-current={isPurchasesActive ? "page" : undefined}
                            >
                                <purchasesItem.icon />
                                <span className="group-data-[collapsible=icon]:hidden">{purchasesItem.label}</span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>

                    <SidebarMenuItem>
                        <SidebarMenuButton
                            asChild
                            tooltip="Documentazione (si apre in una nuova scheda)"
                            className={menuButtonClassName}
                        >
                            <a href={DOCS_URL} target="_blank" rel="noopener noreferrer">
                                <BookOpen />
                                <span className="group-data-[collapsible=icon]:hidden">Documentazione</span>
                                {/* Si apre in un'altra scheda: l'icona lo dice a chi vede, il testo a chi ascolta. */}
                                <ExternalLink
                                    aria-hidden="true"
                                    className="ml-auto size-3 text-muted-foreground group-data-[collapsible=icon]:hidden"
                                />
                                <span className="sr-only">{" (si apre in una nuova scheda)"}</span>
                            </a>
                        </SidebarMenuButton>
                    </SidebarMenuItem>

                    <SidebarMenuItem>
                        <SidebarMenuButton
                            asChild
                            tooltip="Impostazioni"
                            isActive={isSettingsActive}
                            className={menuButtonClassName}
                        >
                            <Link
                                to="/settings"
                                onClick={closeMobile}
                                aria-current={isSettingsActive ? "page" : undefined}
                            >
                                <Settings />
                                <span className="group-data-[collapsible=icon]:hidden">Impostazioni</span>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarFooter>
        </Sidebar>
    );
};

export default MainSidebar;
