import type { RowAction } from "@/components/row-actions";
import { ContextMenuItem, ContextMenuSeparator } from "@/components/ui/context-menu";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { ExternalLink } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

type MenuItemProps = {
    variant?: "default" | "destructive";
    disabled?: boolean;
    onSelect?: () => void;
    children?: ReactNode;
};

/** Le due varianti dello stesso menu di riga: il tasto destro (`ContextMenu`) e il pulsante ⋯ (`DropdownMenu`). */
const menuParts = {
    context: { Item: ContextMenuItem, Separator: ContextMenuSeparator },
    dropdown: { Item: DropdownMenuItem, Separator: DropdownMenuSeparator },
} satisfies Record<string, { Item: ComponentType<MenuItemProps>; Separator: ComponentType }>;

type RowMenuItemsProps = {
    kind: keyof typeof menuParts;
    /** Presente solo se la tabella apre la riga: dà la voce «Apri» in cima. */
    onOpen?: () => void;
    actions: RowAction[];
};

/**
 * Le voci del menu di una riga: «Apri», le azioni normali, il separatore e le azioni distruttive.
 * Una sola costruzione per il tasto destro e per il pulsante ⋯ della colonna Azioni, così i due
 * menu non si separano mai.
 */
const RowMenuItems = ({ kind, onOpen, actions }: RowMenuItemsProps) => {
    const { Item, Separator } = menuParts[kind];
    const regularActions = actions.filter((action) => action.variant !== "destructive");
    const destructiveActions = actions.filter((action) => action.variant === "destructive");

    return (
        <>
            {onOpen ? (
                <Item onSelect={onOpen}>
                    <ExternalLink />
                    Apri
                </Item>
            ) : null}
            {regularActions.map((action) => (
                <Item key={action.key} disabled={action.disabled} onSelect={action.onSelect}>
                    <action.icon />
                    {action.label}
                </Item>
            ))}
            {destructiveActions.length > 0 && (onOpen || regularActions.length > 0) ? <Separator /> : null}
            {destructiveActions.map((action) => (
                <Item key={action.key} variant="destructive" disabled={action.disabled} onSelect={action.onSelect}>
                    <action.icon />
                    {action.label}
                </Item>
            ))}
        </>
    );
};

export default RowMenuItems;
