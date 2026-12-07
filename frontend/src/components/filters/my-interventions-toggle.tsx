import { UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type MyInterventionsToggleProps = {
    pressed: boolean;
    onPressedChange: (pressed: boolean) => void;
    className?: string;
};

/**
 * «I miei interventi»: mostra solo quelli del collaboratore collegato al proprio account.
 * Lo usano la lista (barra dei filtri e pannello su telefono) e il calendario; chi lo mostra
 * decide se renderlo, perché ha senso solo con un account collegato (`user.collaboratorId`).
 */
const MyInterventionsToggle = ({ pressed, onPressedChange, className }: MyInterventionsToggleProps) => (
    <Button
        type="button"
        variant={pressed ? "default" : "outline"}
        aria-pressed={pressed}
        className={cn("h-10 gap-2", pressed && "border-primary", className)}
        onClick={() => onPressedChange(!pressed)}
    >
        <UserRound className="size-4" aria-hidden />I miei interventi
    </Button>
);

export default MyInterventionsToggle;
