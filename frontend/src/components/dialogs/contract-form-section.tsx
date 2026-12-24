import { useId, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Un gruppo di campi con il suo titolo, per le sezioni affiancate del dialogo su desktop. Un
 * `section` con `h3` (il titolo del dialogo è l'`h2`): chi naviga per titoli salta da un gruppo
 * all'altro.
 */
const ContractFormSection = ({
    title,
    className,
    children,
}: {
    title: string;
    className?: string;
    children: ReactNode;
}) => {
    const titleId = useId();

    return (
        <section aria-labelledby={titleId} className={cn("grid content-start gap-3 rounded-lg border p-3", className)}>
            <h3 id={titleId} className="text-sm font-semibold text-muted-foreground">
                {title}
            </h3>
            {children}
        </section>
    );
};

export default ContractFormSection;
