import PhoneCreateSheet from "@/components/phone/phone-create-sheet";
import PhoneMoreSheet from "@/components/phone/phone-more-sheet";
import { isPathActive } from "@/lib/navigation";
import { cn } from "@/lib/utils";
import { HardHat, LayoutDashboard, Menu, Plus, Users, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Link, useLocation } from "react-router-dom";

const links: { label: string; path: string; icon: LucideIcon }[] = [
    { label: "Oggi", path: "/dashboard", icon: LayoutDashboard },
    { label: "Interventi", path: "/interventions", icon: HardHat },
    { label: "Clienti", path: "/clients", icon: Users },
];

// Solo icone: il nome è in `aria-label`. La voce attiva ha la pillola più chiara e l'icona piena, così
// non la dice solo il colore.
const itemClassName =
    "flex h-13 cursor-pointer items-center justify-center rounded-(--radius-pill) outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus-ring [&_svg]:size-6";
const activeClassName = "bg-primary/16 text-primary-text [&_svg]:fill-current/35";
const idleClassName = "text-foreground active:bg-foreground/10";

type PhoneNavProps = {
    /** La barra si vede solo sul telefono; «Crea» e «Altro» restano montati anche ruotandolo (vedi `MainLayout`). */
    isVisible: boolean;
    /** Dopo una creazione dal pulsante «Crea»: la pagina aperta rilegge i suoi dati. */
    onCreated: () => Promise<unknown>;
};

/**
 * La barra in basso del telefono: una capsula traslucida, chiara o scura come il tema, staccata dai bordi, con il contenuto che le scorre
 * dietro e sfuma. Prima si navigava solo dal menu in alto a sinistra, il punto più lontano dal pollice.
 *
 * Sparisce dove la pagina ha la sua barra di azioni (`PhoneActionBar`): stanno nello stesso posto.
 */
const PhoneNav = ({ isVisible, onCreated }: PhoneNavProps) => {
    const { pathname } = useLocation();
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [isMoreOpen, setIsMoreOpen] = useState(false);
    const isInBar = links.some((link) => isPathActive(pathname, link.path));

    const renderLink = ({ label, path, icon: Icon }: (typeof links)[number]) => {
        const active = isPathActive(pathname, path);

        return (
            <Link
                key={path}
                to={path}
                aria-label={label}
                aria-current={active ? "page" : undefined}
                className={cn(itemClassName, active ? activeClassName : idleClassName)}
            >
                <Icon aria-hidden="true" />
            </Link>
        );
    };

    return (
        <>
            <div
                hidden={!isVisible}
                className="pointer-events-none fixed inset-x-0 bottom-0 z-30 bg-linear-to-t from-background/35 to-transparent px-3 pt-10 pb-[calc(0.75rem+env(safe-area-inset-bottom))] [body:has([data-phone-action-bar])_&]:hidden"
            >
                <nav
                    aria-label="Navigazione principale"
                    className="pointer-events-auto mx-auto grid max-w-md grid-cols-5 items-center gap-0.5 rounded-(--radius-pill) bg-card/45 p-1.5 shadow-lg ring-1 ring-border backdrop-blur-md backdrop-saturate-150"
                >
                    {renderLink(links[0])}
                    {renderLink(links[1])}
                    <button
                        type="button"
                        aria-label="Crea"
                        aria-haspopup="dialog"
                        onClick={() => setIsCreateOpen(true)}
                        className={cn(
                            itemClassName,
                            "bg-primary text-primary-foreground focus-visible:outline-white active:bg-primary/80"
                        )}
                    >
                        <Plus aria-hidden="true" className="size-7!" />
                    </button>
                    {renderLink(links[2])}
                    <button
                        type="button"
                        aria-label="Altro"
                        aria-haspopup="dialog"
                        onClick={() => setIsMoreOpen(true)}
                        className={cn(itemClassName, isInBar ? idleClassName : activeClassName)}
                    >
                        <Menu aria-hidden="true" />
                    </button>
                </nav>
            </div>

            <PhoneCreateSheet open={isCreateOpen} onOpenChange={setIsCreateOpen} onCreated={onCreated} />
            <PhoneMoreSheet open={isMoreOpen} onOpenChange={setIsMoreOpen} />
        </>
    );
};

export default PhoneNav;
