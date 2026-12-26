import ChangePasswordDialog from "@/components/dialogs/settings/changePasswordDialog";
import { PhoneRowButton, PhoneRowLink } from "@/components/phone/phone-row";
import PhoneSheet from "@/components/phone/phone-sheet";
import { useAuth } from "@/components/use-auth";
import { useLogout } from "@/hooks/useLogout";
import { DOCS_URL, isPathActive, phoneMoreGroups } from "@/lib/navigation";
import { BookOpen, ChevronRight, KeyRound, LogOut, Settings } from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

const chevron = <ChevronRight aria-hidden="true" className="size-4! text-muted-foreground" />;

const groupTitleClassName = "mt-4 mb-1 px-2 text-sm font-semibold text-muted-foreground";

type PhoneMoreSheetProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
};

/** «Altro» della barra in basso: le pagine che non stanno nella barra, e l'account (che sul telefono non è nell'intestazione). */
const PhoneMoreSheet = ({ open, onOpenChange }: PhoneMoreSheetProps) => {
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const { user } = useAuth();
    const logout = useLogout();
    const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);

    return (
        <>
            <PhoneSheet open={open} onOpenChange={onOpenChange} title="Altro">
                {(closeThen) => {
                    const linkProps = (to: string) => ({
                        to,
                        trailing: chevron,
                        "aria-current": isPathActive(pathname, to) ? ("page" as const) : undefined,
                        // Resta un collegamento vero; il tocco normale chiude prima il pannello (vedi `closeThen`).
                        onClick: (event: React.MouseEvent) => {
                            if (event.ctrlKey || event.metaKey || event.shiftKey) {
                                return;
                            }
                            event.preventDefault();
                            closeThen(() => navigate(to));
                        },
                    });

                    return (
                        <nav aria-label="Altre pagine">
                            {phoneMoreGroups.map((group) => (
                                <section key={group.label}>
                                    <h3 className={groupTitleClassName}>{group.label}</h3>
                                    {group.items.map((item) => (
                                        <PhoneRowLink key={item.path} icon={item.icon} {...linkProps(item.path)}>
                                            {item.label}
                                        </PhoneRowLink>
                                    ))}
                                </section>
                            ))}

                            <h3 className={groupTitleClassName}>
                                {user ? `Accesso come ${user.username}` : "Account"}
                            </h3>
                            <PhoneRowLink icon={Settings} {...linkProps("/settings")}>
                                Impostazioni
                            </PhoneRowLink>
                            <PhoneRowLink
                                icon={BookOpen}
                                to={DOCS_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                trailing={chevron}
                            >
                                Documentazione<span className="sr-only"> (si apre in una nuova scheda)</span>
                            </PhoneRowLink>
                            <PhoneRowButton
                                icon={KeyRound}
                                onClick={() => closeThen(() => setIsChangePasswordOpen(true))}
                            >
                                Cambia password
                            </PhoneRowButton>
                            <PhoneRowButton icon={LogOut} onClick={() => closeThen(() => void logout())}>
                                Esci
                            </PhoneRowButton>
                        </nav>
                    );
                }}
            </PhoneSheet>

            <ChangePasswordDialog open={isChangePasswordOpen} onOpenChange={setIsChangePasswordOpen} />
        </>
    );
};

export default PhoneMoreSheet;
