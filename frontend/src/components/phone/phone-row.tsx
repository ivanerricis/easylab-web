import type { LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

/** Una voce a tutta larghezza (pannelli «Altro» e azioni, righe «Da seguire»): 52px, comoda col pollice. */
const rowClassName =
    "flex min-h-13 w-full cursor-pointer items-center gap-3.5 rounded-lg px-2 py-2 text-left text-base outline-none active:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus-ring) disabled:opacity-50 [&>svg]:size-5 [&>svg]:shrink-0";

type RowContentProps = {
    icon: LucideIcon;
    /** Quello che sta in fondo alla riga: un numero, una freccia. */
    trailing?: ReactNode;
    destructive?: boolean;
    children: ReactNode;
};

const RowContent = ({ icon: Icon, trailing, destructive, children }: RowContentProps) => (
    <>
        <Icon aria-hidden="true" className={destructive ? "text-destructive-text" : "text-primary-text"} />
        <span className={cn("min-w-0 flex-1", destructive && "text-destructive-text")}>{children}</span>
        {trailing}
    </>
);

export const PhoneRowButton = ({
    icon,
    trailing,
    destructive,
    children,
    className,
    ...props
}: RowContentProps & Omit<ComponentProps<"button">, "children">) => (
    <button type="button" className={cn(rowClassName, className)} {...props}>
        <RowContent icon={icon} trailing={trailing} destructive={destructive}>
            {children}
        </RowContent>
    </button>
);

export const PhoneRowLink = ({
    icon,
    trailing,
    destructive,
    children,
    className,
    ...props
}: RowContentProps & Omit<ComponentProps<typeof Link>, "children">) => (
    <Link
        className={cn(rowClassName, "aria-[current=page]:bg-muted aria-[current=page]:font-semibold", className)}
        {...props}
    >
        <RowContent icon={icon} trailing={trailing} destructive={destructive}>
            {children}
        </RowContent>
    </Link>
);
