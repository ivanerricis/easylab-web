import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * `containerClassName` va al contenitore che scorre, non alla tabella. Serve soprattutto per
 * nasconderla su mobile, dove al suo posto ci sono le schede: con `hidden` sulla sola `<table>`
 * il contenitore restava lì con il suo `h-full`, cioè alto quanto tutta l'area della lista e
 * vuoto, e le schede cominciavano sotto, fuori dal primo schermo.
 */
function Table({
    className,
    containerClassName,
    ...props
}: React.ComponentProps<"table"> & { containerClassName?: string }) {
    return (
        <div
            data-slot="table-container"
            className={cn("scroll-hint-y relative h-full w-full scroll-hint-x overflow-auto", containerClassName)}
        >
            <table data-slot="table" className={cn("w-full caption-bottom text-sm", className)} {...props} />
        </div>
    );
}

/**
 * L'intestazione è bianca come le righe (`--table-header`), con il testo pieno in semigrassetto e
 * un bordo di 2 px del colore principale tutto intorno: prima era una barra del colore principale che
 * pesava più delle righe, e un grigio provato dopo si confondeva con lo sfondo della pagina. La
 * bordo è un'ombra interna sulle celle (`TableHead`: sopra e sotto su tutte, il lato sinistro sulla
 * prima e il destro sull'ultima), non il bordo della riga: con l'intestazione `sticky` il bordo di
 * `tr` resta indietro mentre si scorre. Le righe sotto hanno solo la linea orizzontale
 * sottile; l'intestazione non prende la tinta di hover di `TableRow` (`in-[thead]:hover:bg-transparent`).
 */
function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
    return (
        <thead
            data-slot="table-header"
            className={cn("sticky top-0 z-10 bg-table-header [&_tr]:border-b-0", className)}
            {...props}
        />
    );
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
    return <tbody data-slot="table-body" className={cn(className)} {...props} />;
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
    return (
        <tfoot
            data-slot="table-footer"
            className={cn("border-t bg-muted/50 font-medium [&>tr]:last:border-b-0", className)}
            {...props}
        />
    );
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
    return (
        <tr
            data-slot="table-row"
            className={cn(
                "border-b border-border transition-colors duration-50 hover:bg-muted/50 in-[thead]:hover:bg-transparent has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
                className
            )}
            {...props}
        />
    );
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
    return (
        <th
            data-slot="table-head"
            className={cn(
                "h-10 px-2 text-left align-middle font-semibold whitespace-nowrap text-table-header-foreground shadow-[inset_0_-2px_0_var(--primary),inset_0_2px_0_var(--primary)] first:shadow-[inset_0_-2px_0_var(--primary),inset_0_2px_0_var(--primary),inset_2px_0_0_var(--primary)] last:shadow-[inset_0_-2px_0_var(--primary),inset_0_2px_0_var(--primary),inset_-2px_0_0_var(--primary)] [&:has([role=checkbox])]:pr-0",
                className
            )}
            {...props}
        />
    );
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
    return (
        <td
            data-slot="table-cell"
            className={cn("p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0", className)}
            {...props}
        />
    );
}

function TableCaption({ className, ...props }: React.ComponentProps<"caption">) {
    return (
        <caption data-slot="table-caption" className={cn("mt-4 text-sm text-muted-foreground", className)} {...props} />
    );
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
