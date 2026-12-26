import {
    BookUser,
    Boxes,
    Bug,
    Building2,
    Database,
    FileSignature,
    HardHat,
    LayoutDashboard,
    MonitorSmartphone,
    ShoppingCart,
    Users,
    Wallet,
    Wrench,
    type LucideIcon,
} from "lucide-react";

// La guida per chi usa l'app, non la home del sito: la parte tecnica (server, backup) è per gli amministratori.
export const DOCS_URL = "https://ivanerricis.github.io/easylab-web/guida/";

export type SidebarItem = {
    label: string;
    path: string;
    icon: LucideIcon;
};

/** Un gruppo richiudibile: le sue voci stanno sotto un'unica voce, come «Contratti» o «Anagrafiche». */
export type SidebarGroupDef = {
    /** Identifica il gruppo nella memoria dello stato aperto/chiuso. */
    key: string;
    label: string;
    icon: LucideIcon;
    items: SidebarItem[];
};

export const isSidebarGroupDef = (entry: SidebarItem | SidebarGroupDef): entry is SidebarGroupDef => "items" in entry;

const contractsItem: SidebarItem = { label: "Contratti", path: "/contracts", icon: FileSignature };
const providersItem: SidebarItem = { label: "Fornitori", path: "/providers", icon: Building2 };
const directoryItems: SidebarItem[] = [
    { label: "Dispositivi", path: "/customer-devices", icon: MonitorSmartphone },
    { label: "Collaboratori", path: "/collaborators", icon: BookUser },
    { label: "Tecnici esterni", path: "/technicians", icon: Wrench },
    { label: "Modelli", path: "/devices", icon: Boxes },
    { label: "Difetti", path: "/issues", icon: Bug },
];

// Voci dirette per ciò che si usa ogni giorno, due gruppi per il resto (variante «misto»).
export const sidebarEntries: (SidebarItem | SidebarGroupDef)[] = [
    { label: "Dashboard", path: "/dashboard", icon: LayoutDashboard },
    { label: "Interventi", path: "/interventions", icon: HardHat },
    { label: "Clienti", path: "/clients", icon: Users },
    {
        key: "contracts",
        label: "Contratti",
        icon: FileSignature,
        items: [contractsItem, providersItem],
    },
    {
        key: "directories",
        label: "Anagrafiche",
        icon: Database,
        items: directoryItems,
    },
];

export const cashItem: SidebarItem = { label: "Cassa", path: "/cash", icon: Wallet };
export const purchasesItem: SidebarItem = { label: "Da acquistare", path: "/purchases", icon: ShoppingCart };

/** I gruppi di «Altro» sul telefono: le pagine che non stanno nella barra in basso. */
export const phoneMoreGroups: { label: string; items: SidebarItem[] }[] = [
    { label: "Lavoro", items: [contractsItem, cashItem, purchasesItem] },
    { label: "Anagrafiche", items: [...directoryItems, providersItem] },
];

export const isPathActive = (pathname: string, itemPath: string) => {
    if (pathname === itemPath) {
        return true;
    }

    return pathname.startsWith(`${itemPath}/`);
};
