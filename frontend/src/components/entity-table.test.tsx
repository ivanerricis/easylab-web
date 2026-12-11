import { act, createEvent, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState, type ReactNode } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EntityCardList from "./entity-card-list";
import EntityTable, { type EntityColumn } from "./entity-table";
import type { RowAction } from "./row-actions";
import { Pencil, Trash2 } from "lucide-react";

type Row = { id: number; firstName: string; lastName: string | null; status: string; email: string };

const columns: EntityColumn<Row>[] = [
    { key: "id", header: "ID", render: (row) => row.id },
    { key: "firstName", header: "Nome", cardSlot: "title", render: (row) => row.firstName },
    { key: "lastName", header: "Cognome", cardSlot: "title", render: (row) => row.lastName ?? "-" },
    { key: "status", header: "Stato", cardSlot: "badge", render: (row) => row.status },
    { key: "email", header: "Email", cardSlot: "wide", render: (row) => row.email },
    { key: "actions", header: "Azioni", render: () => null },
];

// I pulsanti di riga hanno un tooltip, che vuole il suo provider.
const TestProviders = ({ children }: { children: ReactNode }) => (
    <MemoryRouter>
        <TooltipProvider>{children}</TooltipProvider>
    </MemoryRouter>
);

const editActions = (row: Row): RowAction[] => [
    { key: "edit", label: "Modifica", ariaLabel: `Modifica ${row.id}`, icon: Pencil, onSelect: () => {} },
];

const rows: Row[] = [
    { id: 1, firstName: "Mario", lastName: "Rossi", status: "Aperto", email: "mario@example.com" },
    { id: 2, firstName: "Anna", lastName: null, status: "Chiuso", email: "anna@example.com" },
];

beforeEach(() => {
    localStorage.clear();
});

/**
 * La tabella e le schede sono entrambe nel DOM e si alternano per CSS (`sm:table` /
 * `sm:hidden`), che jsdom non applica: per questo le query restano dentro l'una o l'altra.
 */
const renderTable = (props: Partial<Parameters<typeof EntityTable<Row>>[0]> = {}) =>
    render(
        <EntityTable<Row>
            tableKey="test"
            columns={columns}
            rows={rows}
            getRowKey={(row) => row.id}
            emptyMessage="Nessun elemento."
            getRowActions={editActions}
            {...props}
        />,
        // Il Router serve al ripristino dello scroll, che tiene le posizioni per voce di cronologia.
        { wrapper: TestProviders }
    );

describe("EntityTable: ordinamento dalle intestazioni", () => {
    const sortableColumns: EntityColumn<Row>[] = columns.map((column) =>
        column.key === "firstName"
            ? { ...column, sortKey: "name" }
            : column.key === "id"
              ? { ...column, sortKey: "createdAt", defaultSortDirection: "desc" }
              : column
    );

    it("rende cliccabili solo le colonne che il server sa ordinare, e segna quella in uso", () => {
        renderTable({
            columns: sortableColumns,
            sort: { key: "name", direction: "asc" },
            onSortChange: vi.fn(),
        });
        const table = screen.getByRole("table");

        expect(within(table).getByRole("button", { name: "Nome" })).toBeInTheDocument();
        expect(within(table).getByRole("button", { name: "ID" })).toBeInTheDocument();
        expect(within(table).queryByRole("button", { name: "Email" })).not.toBeInTheDocument();
        expect(within(table).getByRole("columnheader", { name: "Nome" })).toHaveAttribute("aria-sort", "ascending");
        expect(within(table).getByRole("columnheader", { name: "ID" })).not.toHaveAttribute("aria-sort");
    });

    it("il primo clic usa il verso della colonna, il secondo lo inverte", () => {
        const onSortChange = vi.fn();
        const { rerender } = renderTable({
            columns: sortableColumns,
            sort: { key: "name", direction: "asc" },
            onSortChange,
        });
        const table = screen.getByRole("table");

        fireEvent.click(within(table).getByRole("button", { name: "ID" }));
        expect(onSortChange).toHaveBeenLastCalledWith({ key: "createdAt", direction: "desc" });

        fireEvent.click(within(table).getByRole("button", { name: "Nome" }));
        expect(onSortChange).toHaveBeenLastCalledWith({ key: "name", direction: "desc" });

        rerender(
            <EntityTable<Row>
                tableKey="test"
                columns={sortableColumns}
                rows={rows}
                getRowKey={(row) => row.id}
                emptyMessage="Nessun elemento."
                getRowActions={() => []}
                sort={{ key: "name", direction: "desc" }}
                onSortChange={onSortChange}
            />
        );
        expect(within(table).getByRole("columnheader", { name: "Nome" })).toHaveAttribute("aria-sort", "descending");
        fireEvent.click(within(table).getByRole("button", { name: "Nome" }));
        expect(onSortChange).toHaveBeenLastCalledWith({ key: "name", direction: "asc" });
    });

    it("senza onSortChange le intestazioni restano testo", () => {
        renderTable({ columns: sortableColumns, sort: { key: "name", direction: "asc" } });

        expect(within(screen.getByRole("table")).queryByRole("button", { name: "Nome" })).not.toBeInTheDocument();
    });
});

describe("EntityTable: colonne nascoste", () => {
    it("toglie le colonne dalla tabella ma non dalle schede", () => {
        renderTable({ hiddenColumnKeys: ["email", "id"] });
        const table = screen.getByRole("table");

        expect(
            within(table)
                .getAllByRole("columnheader")
                .map((cell) => cell.textContent)
        ).toEqual(["Nome", "Cognome", "Stato", "Azioni"]);
        expect(within(table).queryByText("mario@example.com")).not.toBeInTheDocument();
        // Nelle schede (mobile) l'email c'è ancora: lì il menu non esiste.
        expect(screen.getByText("mario@example.com")).toBeInTheDocument();
    });
});

describe("EntityTable: riordino delle colonne", () => {
    const headerCell = (name: string) => within(screen.getByRole("table")).getByRole("columnheader", { name });
    const dataTransfer = () => ({ setData: vi.fn(), effectAllowed: "" });

    /**
     * jsdom non ha layout e i suoi eventi di drag non portano `clientX`: lo si aggiunge a mano.
     * Con il rettangolo della colonna a zero, un valore negativo cade nella metà sinistra e uno
     * positivo nella destra.
     */
    const fireDragEvent = (type: "dragOver" | "drop", name: string, side: "before" | "after") => {
        const event = createEvent[type](headerCell(name), { dataTransfer: dataTransfer() });

        Object.defineProperty(event, "clientX", { value: side === "before" ? -1 : 1 });
        fireEvent(headerCell(name), event);
    };

    const dragColumn = (from: string, to: string, side: "before" | "after") => {
        fireEvent.dragStart(headerCell(from), { dataTransfer: dataTransfer() });
        fireDragEvent("dragOver", to, side);
        fireDragEvent("drop", to, side);
    };

    it("senza onColumnMove le intestazioni non sono trascinabili", () => {
        renderTable();

        expect(headerCell("Nome")).not.toHaveAttribute("draggable");
    });

    it("rende trascinabili tutte le intestazioni tranne le azioni", () => {
        renderTable({ onColumnMove: vi.fn() });

        expect(headerCell("Nome")).toHaveAttribute("draggable", "true");
        expect(headerCell("Azioni")).not.toHaveAttribute("draggable");
    });

    it("rilasciando sulla metà sinistra mette la colonna prima di quella sotto il puntatore", () => {
        const onColumnMove = vi.fn();

        renderTable({ onColumnMove });
        dragColumn("Email", "Nome", "before");

        // id, firstName, lastName, status, email, actions: email (4) prima di firstName (1).
        expect(onColumnMove).toHaveBeenCalledWith("email", 1);
    });

    it("rilasciando sulla metà destra mette la colonna dopo, con l'indice corretto dopo lo spostamento", () => {
        const onColumnMove = vi.fn();

        renderTable({ onColumnMove });
        dragColumn("ID", "Cognome", "after");

        // id (0) dopo lastName (2): finisce all'indice 2, perché togliendola le altre scalano.
        expect(onColumnMove).toHaveBeenCalledWith("id", 2);
    });

    it("calcola l'indice sull'elenco completo, anche con colonne nascoste in mezzo", () => {
        const onColumnMove = vi.fn();

        renderTable({ onColumnMove, hiddenColumnKeys: ["lastName", "status"] });
        dragColumn("ID", "Email", "after");

        // Visibili: ID, Nome, Email, Azioni; ma nell'elenco completo email è alla posizione 4.
        expect(onColumnMove).toHaveBeenCalledWith("id", 4);
    });

    it("non chiama onColumnMove se la colonna resterebbe dov'è", () => {
        const onColumnMove = vi.fn();

        renderTable({ onColumnMove });
        dragColumn("Nome", "Nome", "after");
        dragColumn("Nome", "ID", "after");

        expect(onColumnMove).not.toHaveBeenCalled();
    });

    it("la colonna delle azioni non accetta rilasci", () => {
        const onColumnMove = vi.fn();

        renderTable({ onColumnMove });
        dragColumn("Email", "Azioni", "before");

        expect(onColumnMove).not.toHaveBeenCalled();
    });

    it("mostra dove cadrà la colonna e toglie l'indicatore a fine trascinamento", () => {
        renderTable({ onColumnMove: vi.fn() });

        fireEvent.dragStart(headerCell("Email"), { dataTransfer: dataTransfer() });
        fireDragEvent("dragOver", "Nome", "before");
        expect(headerCell("Nome")).toHaveAttribute("data-drop-side", "before");
        expect(headerCell("Email")).toHaveAttribute("data-dragging", "true");
        // La linea prosegue nel corpo, sulla colonna di destinazione.
        const nomeIndex = Array.from(headerCell("Nome").parentElement!.children).indexOf(headerCell("Nome"));
        const dropLineRule = () =>
            Array.from(document.querySelectorAll("style"))
                .map((style) => style.textContent ?? "")
                .find((css) => css.includes("data-column-drag-table"));
        expect(dropLineRule()).toContain(`tbody tr > :nth-child(${nomeIndex + 1})`);
        expect(dropLineRule()).toContain("inset 4px");

        fireEvent.dragEnd(headerCell("Email"));
        expect(dropLineRule()).toBeUndefined();
        expect(headerCell("Nome")).not.toHaveAttribute("data-drop-side");
        expect(headerCell("Email")).not.toHaveAttribute("data-dragging");
    });

    it("non avvia il trascinamento dalla maniglia di ridimensionamento", () => {
        const onColumnMove = vi.fn();

        renderTable({ onColumnMove });
        const handle = document.createElement("span");

        handle.setAttribute("data-column-resize-handle", "");
        headerCell("Nome").appendChild(handle);

        fireEvent.mouseDown(handle);
        const notCancelled = fireEvent.dragStart(headerCell("Nome"), { dataTransfer: dataTransfer() });

        expect(notCancelled).toBe(false);
        fireDragEvent("dragOver", "Cognome", "after");
        fireDragEvent("drop", "Cognome", "after");
        expect(onColumnMove).not.toHaveBeenCalled();
    });

    it("l'ordinamento per clic sull'intestazione continua a funzionare", () => {
        const onSortChange = vi.fn();

        renderTable({
            onColumnMove: vi.fn(),
            onSortChange,
            columns: columns.map((column) => (column.key === "firstName" ? { ...column, sortKey: "name" } : column)),
        });
        fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Nome" }));

        expect(onSortChange).toHaveBeenCalledWith({ key: "name", direction: "asc" });
    });

    it("con l'ordine cambiato le colonne seguono quello ricevuto, anche nelle righe", () => {
        const { rerender } = renderTable();
        const reordered = [columns[1], columns[0], ...columns.slice(2)];

        rerender(
            <EntityTable<Row>
                tableKey="test"
                columns={reordered}
                rows={rows}
                getRowKey={(row) => row.id}
                emptyMessage="Nessun elemento."
            />
        );

        const table = screen.getByRole("table");

        expect(
            within(table)
                .getAllByRole("columnheader")
                .slice(0, 2)
                .map((cell) => cell.textContent)
        ).toEqual(["Nome", "ID"]);
        expect(within(table).getAllByRole("row")[1].querySelectorAll("td")[0]).toHaveTextContent("Mario");
    });
});

describe("EntityTable: colonne non nascondibili", () => {
    /**
     * Lo "Stato" dei report è diventato non nascondibile dopo che qualcuno l'aveva già nascosto:
     * la chiave salvata nelle preferenze non deve più toglierlo dalla tabella.
     */
    it("disegna una colonna con hideable: false anche se è fra le nascoste", () => {
        renderTable({
            columns: columns.map((column) => (column.key === "status" ? { ...column, hideable: false } : column)),
            hiddenColumnKeys: ["status", "email"],
        });
        const table = screen.getByRole("table");

        expect(within(table).getByRole("columnheader", { name: "Stato" })).toBeInTheDocument();
        expect(within(table).queryByRole("columnheader", { name: "Email" })).not.toBeInTheDocument();
    });
});

describe("EntityTable", () => {
    it("disegna intestazioni, valori e azioni di ogni riga", () => {
        renderTable();
        const table = screen.getByRole("table");

        expect(
            within(table)
                .getAllByRole("columnheader")
                .map((cell) => cell.textContent)
        ).toEqual(["ID", "Nome", "Cognome", "Stato", "Email", "Azioni"]);
        expect(within(table).getAllByRole("row")).toHaveLength(3);
        expect(within(table).getByText("mario@example.com")).toBeInTheDocument();
        expect(within(table).getByRole("button", { name: "Modifica 2" })).toBeInTheDocument();
    });

    it("mostra il messaggio di lista vuota", () => {
        renderTable({ rows: [] });

        expect(within(screen.getByRole("table")).getByText("Nessun elemento.")).toBeInTheDocument();
    });

    /** Una lista che non si è potuta leggere non deve dire "Nessun elemento.". */
    it("senza righe e con un errore di caricamento mostra l'errore e 'Riprova', in tabella e nelle schede", () => {
        const onRetry = vi.fn();
        renderTable({ rows: [], loadError: "Impossibile caricare i report", onRetry });

        expect(screen.queryByText("Nessun elemento.")).not.toBeInTheDocument();

        const table = screen.getByRole("table");
        expect(within(table).getByText("Impossibile caricare i report.")).toBeInTheDocument();
        fireEvent.click(within(table).getByRole("button", { name: "Riprova" }));
        expect(onRetry).toHaveBeenCalledTimes(1);

        // Le schede su mobile: tutto ciò che non è la tabella.
        const buttons = screen.getAllByRole("button", { name: "Riprova" });
        expect(buttons).toHaveLength(2);
        fireEvent.click(buttons.find((button) => !table.contains(button))!);
        expect(onRetry).toHaveBeenCalledTimes(2);
    });

    it("con delle righe già in tabella un errore di ricarica le lascia dove sono", () => {
        renderTable({ loadError: "Impossibile caricare i report", onRetry: vi.fn() });

        expect(within(screen.getByRole("table")).getByText("Mario")).toBeInTheDocument();
        expect(screen.queryByText("Impossibile caricare i report.")).not.toBeInTheDocument();
    });

    /**
     * Con "Tutte" le righe per pagina valgono 5000: una riga-scheletro per record bloccava il
     * browser per minuti prima ancora che arrivassero i dati.
     */
    it("limita le righe-scheletro del primo caricamento", () => {
        renderTable({ rows: [], isInitialLoading: true, skeletonRowCount: 5000 });
        const table = screen.getByRole("table");

        expect(table).toHaveAttribute("aria-busy", "true");
        // Una riga d'intestazione più le quindici di scheletro.
        expect(within(table).getAllByRole("row")).toHaveLength(16);
        expect(within(table).queryByText("Nessun elemento.")).not.toBeInTheDocument();
    });

    it("apre la riga con il doppio click, ma non dai pulsanti di riga", () => {
        const onRowOpen = vi.fn();
        renderTable({ onRowOpen });
        const table = screen.getByRole("table");

        fireEvent.doubleClick(within(table).getByText("Mario"));
        expect(onRowOpen).toHaveBeenCalledWith(rows[0]);

        onRowOpen.mockClear();
        fireEvent.doubleClick(within(table).getByRole("button", { name: "Modifica 1" }));
        expect(onRowOpen).not.toHaveBeenCalled();
    });

    it("su touch apre la riga con un tocco solo; col mouse il click singolo non apre", () => {
        const onRowOpen = vi.fn();
        renderTable({ onRowOpen });
        const table = screen.getByRole("table");
        const cell = within(table).getByText("Mario");

        fireEvent.pointerDown(cell, { pointerType: "mouse" });
        fireEvent.click(cell);
        expect(onRowOpen).not.toHaveBeenCalled();

        fireEvent.pointerDown(cell, { pointerType: "touch" });
        fireEvent.click(cell);
        expect(onRowOpen).toHaveBeenCalledWith(rows[0]);

        // Un tocco su un pulsante di riga resta del pulsante.
        onRowOpen.mockClear();
        const button = within(table).getByRole("button", { name: "Modifica 1" });
        fireEvent.pointerDown(button, { pointerType: "touch" });
        fireEvent.click(button);
        expect(onRowOpen).not.toHaveBeenCalled();
    });

    it("apre la riga da tastiera con Invio e con Spazio, solo se il focus è sulla riga", () => {
        const onRowOpen = vi.fn();
        renderTable({ onRowOpen });
        const row = within(screen.getByRole("table")).getAllByRole("row")[1];

        expect(fireEvent.keyDown(row, { key: " " })).toBe(false);
        expect(onRowOpen).toHaveBeenCalledWith(rows[0]);

        onRowOpen.mockClear();
        fireEvent.keyDown(row, { key: "Enter" });
        expect(onRowOpen).toHaveBeenCalledTimes(1);

        onRowOpen.mockClear();
        fireEvent.keyDown(within(row).getByRole("button", { name: "Modifica 1" }), { key: " " });
        expect(onRowOpen).not.toHaveBeenCalled();
    });

    it("apre la scheda su mobile dal pulsante del titolo, usabile da tastiera", async () => {
        const onRowOpen = vi.fn();
        render(
            <EntityCardList<Row>
                columns={columns}
                rows={rows}
                getRowKey={(row) => row.id}
                emptyMessage="Nessun elemento."
                onRowOpen={onRowOpen}
            />
        );
        const button = screen.getByRole("button", { name: /Mario\s*Rossi/ });

        button.focus();
        await userEvent.keyboard("{Enter}");

        expect(onRowOpen).toHaveBeenCalledWith(rows[0]);
    });

    /**
     * Q5: `HoverDetailCell` (usato per "Altro" nelle colonne di difetto/tipo) è un `<button>`
     * dentro una colonna qualunque, non nella cella delle azioni: prima solo la cella delle
     * azioni e `CustomerLink` fermavano il doppio click con `stopPropagation`, e un doppio
     * click su un bottone come questo apriva sia il suo popover sia la scheda della riga. La
     * correzione riconosce qualunque punto interattivo dal `target`, non da dove sta nella riga.
     */
    it("non apre la riga dal doppio click su un bottone dentro una colonna qualunque", () => {
        const onRowOpen = vi.fn();
        const columnsWithButton: EntityColumn<Row>[] = columns.map((column) =>
            column.key === "email"
                ? { ...column, render: (row) => <button type="button">Altro: {row.email}</button> }
                : column
        );
        renderTable({ columns: columnsWithButton, onRowOpen });
        const table = screen.getByRole("table");

        fireEvent.doubleClick(within(table).getByRole("button", { name: /Altro: mario/ }));

        expect(onRowOpen).not.toHaveBeenCalled();
    });

    it("colora le righe secondo lo stato", () => {
        renderTable({ getRowStatusColor: (row) => (row.status === "Aperto" ? "red" : "green") });
        const [, first, second] = within(screen.getByRole("table")).getAllByRole("row");

        expect(first).toHaveAttribute("data-status-color", "red");
        expect(second).toHaveAttribute("data-status-color", "green");
    });

    it("il colore di stato resta sulla cella ID anche se l'ID non è la prima colonna", () => {
        const idLast = [...columns.filter((column) => column.key !== "id" && column.key !== "actions"), columns[0]];
        const { unmount } = renderTable({ columns: idLast, getRowStatusColor: () => "red" });
        const [, firstRow] = within(screen.getByRole("table")).getAllByRole("row");
        const markedCells = firstRow.querySelectorAll("[data-status-cell]");

        expect(markedCells).toHaveLength(1);
        expect(markedCells[0]).toHaveTextContent(String(rows[0].id));
        unmount();

        // Senza la colonna ID il colore va sulla prima colonna, come prima.
        renderTable({ columns: idLast, hiddenColumnKeys: ["id"], getRowStatusColor: () => "red" });
        const [, rowWithoutId] = within(screen.getByRole("table")).getAllByRole("row");

        expect(rowWithoutId.querySelector("[data-status-cell]")).toBe(rowWithoutId.firstElementChild);
    });

    it("segnala la ricarica senza togliere le righe", () => {
        renderTable({ isRefetching: true });
        const table = screen.getByRole("table");

        expect(table).toHaveAttribute("aria-busy", "true");
        expect(within(table).getByText("Mario")).toBeInTheDocument();
    });
});

describe("EntityTable: menu col tasto destro", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    // Elimina è dichiarata prima di Modifica di proposito: nel menu deve finire comunque in fondo.
    const menuActions = (row: Row): RowAction[] => [
        {
            key: "delete",
            label: "Elimina",
            ariaLabel: `Elimina ${row.id}`,
            icon: Trash2,
            variant: "destructive",
            onSelect: () => onDelete(row),
        },
        { key: "edit", label: "Modifica", ariaLabel: `Modifica ${row.id}`, icon: Pencil, onSelect: () => onEdit(row) },
    ];

    beforeEach(() => {
        onEdit.mockClear();
        onDelete.mockClear();
    });

    const rightClick = (element: Element) => fireEvent.contextMenu(element);

    it("si apre sulla riga con Apri per primo e le azioni distruttive in fondo", async () => {
        renderTable({ getRowActions: menuActions, onRowOpen: vi.fn() });

        rightClick(within(screen.getByRole("table")).getByText("Mario"));

        const items = await screen.findAllByRole("menuitem");
        expect(items.map((item) => item.textContent)).toEqual(["Apri", "Modifica", "Elimina"]);
        expect(items[2]).toHaveAttribute("data-variant", "destructive");
        expect(screen.getByRole("separator")).toBeInTheDocument();
    });

    it("Apri chiama onRowOpen con la riga cliccata", async () => {
        const onRowOpen = vi.fn();
        renderTable({ getRowActions: menuActions, onRowOpen });

        rightClick(within(screen.getByRole("table")).getByText("Anna"));
        await userEvent.click(await screen.findByRole("menuitem", { name: "Apri" }));

        expect(onRowOpen).toHaveBeenCalledWith(rows[1]);
    });

    it("una voce chiama lo stesso gestore del pulsante, con la riga giusta", async () => {
        renderTable({ getRowActions: menuActions });

        rightClick(within(screen.getByRole("table")).getByText("Mario"));
        await userEvent.click(await screen.findByRole("menuitem", { name: "Elimina" }));

        expect(onDelete).toHaveBeenCalledWith(rows[0]);
        expect(onEdit).not.toHaveBeenCalled();
    });

    it("senza onRowOpen non c'è Apri", async () => {
        renderTable({ getRowActions: menuActions });

        rightClick(within(screen.getByRole("table")).getByText("Mario"));

        const items = await screen.findAllByRole("menuitem");
        expect(items.map((item) => item.textContent)).toEqual(["Modifica", "Elimina"]);
    });

    it("sui pulsanti della riga resta il menu del browser", () => {
        renderTable({ getRowActions: menuActions, onRowOpen: vi.fn() });
        const table = screen.getByRole("table");

        const notPrevented = rightClick(within(table).getByRole("button", { name: "Modifica 1" }));

        expect(notPrevented).toBe(true);
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("nell'intestazione resta il menu del browser", () => {
        renderTable({ getRowActions: menuActions, onRowOpen: vi.fn() });

        const notPrevented = rightClick(within(screen.getByRole("table")).getByText("Nome"));

        expect(notPrevented).toBe(true);
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("senza azioni né onRowOpen non si apre niente", () => {
        renderTable({ getRowActions: undefined });

        const notPrevented = rightClick(within(screen.getByRole("table")).getByText("Mario"));

        expect(notPrevented).toBe(true);
        expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    });

    it("doppio click e Invio aprono ancora la riga", () => {
        const onRowOpen = vi.fn();
        renderTable({ getRowActions: menuActions, onRowOpen });
        const table = screen.getByRole("table");

        fireEvent.doubleClick(within(table).getByText("Mario"));
        fireEvent.keyDown(within(table).getAllByRole("row")[2], { key: "Enter" });

        expect(onRowOpen.mock.calls).toEqual([[rows[0]], [rows[1]]]);
    });
});

describe("EntityTable: pulsante ⋯ con la colonna Azioni nascosta", () => {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const menuActions = (row: Row): RowAction[] => [
        {
            key: "delete",
            label: "Elimina",
            ariaLabel: `Elimina ${row.id}`,
            icon: Trash2,
            variant: "destructive",
            onSelect: () => onDelete(row),
        },
        { key: "edit", label: "Modifica", ariaLabel: `Modifica ${row.id}`, icon: Pencil, onSelect: () => onEdit(row) },
    ];

    const rightClickRow = (element: Element) => fireEvent.contextMenu(element);

    beforeEach(() => {
        onEdit.mockClear();
        onDelete.mockClear();
    });

    it("con Azioni nascosta la colonna resta, intitolata «Azioni», con il solo ⋯ per riga", () => {
        renderTable({ getRowActions: menuActions, onRowOpen: vi.fn(), hiddenColumnKeys: ["actions"] });
        const table = screen.getByRole("table");

        expect(within(table).getByRole("columnheader", { name: "Azioni" })).toBeInTheDocument();
        expect(within(table).getAllByRole("button", { name: "Azioni riga" })).toHaveLength(rows.length);
        expect(within(table).queryByRole("button", { name: "Modifica 1" })).not.toBeInTheDocument();
    });

    it("il ⋯ apre le stesse voci del tasto destro: Apri, azioni normali, separatore, distruttive", async () => {
        renderTable({ getRowActions: menuActions, onRowOpen: vi.fn(), hiddenColumnKeys: ["actions"] });
        const table = screen.getByRole("table");

        await userEvent.click(within(table).getAllByRole("button", { name: "Azioni riga" })[0]);
        const dropdownItems = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);
        expect(screen.getByRole("separator")).toBeInTheDocument();
        await userEvent.keyboard("{Escape}");

        rightClickRow(within(table).getByText("Mario"));
        const contextItems = (await screen.findAllByRole("menuitem")).map((item) => item.textContent);

        expect(dropdownItems).toEqual(["Apri", "Modifica", "Elimina"]);
        expect(contextItems).toEqual(dropdownItems);
    });

    it("una voce del ⋯ lavora sulla riga giusta e il clic sul ⋯ non apre la riga", async () => {
        const onRowOpen = vi.fn();
        renderTable({ getRowActions: menuActions, onRowOpen, hiddenColumnKeys: ["actions"] });

        await userEvent.click(within(screen.getByRole("table")).getAllByRole("button", { name: "Azioni riga" })[1]);
        expect(onRowOpen).not.toHaveBeenCalled();
        await userEvent.click(await screen.findByRole("menuitem", { name: "Elimina" }));

        expect(onDelete).toHaveBeenCalledWith(rows[1]);
        expect(onRowOpen).not.toHaveBeenCalled();
    });

    it("«Apri» dal ⋯ apre la riga", async () => {
        const onRowOpen = vi.fn();
        renderTable({ getRowActions: menuActions, onRowOpen, hiddenColumnKeys: ["actions"] });

        await userEvent.click(within(screen.getByRole("table")).getAllByRole("button", { name: "Azioni riga" })[0]);
        await userEvent.click(await screen.findByRole("menuitem", { name: "Apri" }));

        expect(onRowOpen).toHaveBeenCalledWith(rows[0]);
    });

    it("con Azioni visibile ci sono i pulsanti e non il ⋯", () => {
        renderTable({ getRowActions: menuActions, onRowOpen: vi.fn(), hiddenColumnKeys: [] });
        const table = screen.getByRole("table");

        expect(within(table).getByRole("button", { name: "Modifica 1" })).toBeInTheDocument();
        expect(within(table).queryByRole("button", { name: "Azioni riga" })).not.toBeInTheDocument();
    });

    it("senza menu di riga (né azioni né apertura) la colonna nascosta resta nascosta", () => {
        renderTable({ getRowActions: undefined, hiddenColumnKeys: ["actions"] });
        const table = screen.getByRole("table");

        expect(within(table).queryByRole("columnheader", { name: "Azioni" })).not.toBeInTheDocument();
        expect(within(table).queryByRole("button", { name: "Azioni riga" })).not.toBeInTheDocument();
    });

    it("la colonna stretta non è trascinabile", () => {
        renderTable({
            getRowActions: menuActions,
            onRowOpen: vi.fn(),
            hiddenColumnKeys: ["actions"],
            onColumnMove: vi.fn(),
        });

        expect(within(screen.getByRole("table")).getByRole("columnheader", { name: "Azioni" })).not.toHaveAttribute(
            "draggable"
        );
    });
});

describe("EntityTable: valori delle celle", () => {
    it("il segnaposto «-» diventa «—» attenuato", () => {
        renderTable();
        const table = screen.getByRole("table");

        // Anna non ha il cognome: la colonna scrive "-".
        const dash = within(table).getByText("—");
        expect(dash).toHaveClass("cell-quiet");
        expect(within(table).queryByText("-")).not.toBeInTheDocument();
    });
});

describe("EntityCardList", () => {
    const renderCards = (props: Partial<Parameters<typeof EntityCardList<Row>>[0]> = {}) =>
        render(
            <EntityCardList<Row>
                columns={columns.filter((column) => column.key !== "actions")}
                rows={rows}
                getRowKey={(row) => row.id}
                emptyMessage="Nessun elemento."
                renderActions={(row) => <button>Apri {row.id}</button>}
                {...props}
            />
        );

    /**
     * Il pulsante che apre la scheda conteneva il titolo: un titolo con un link (il cliente) o un
     * pulsante (il tipo di intervento con il dettaglio a comparsa) finiva annidato in un pulsante,
     * HTML non valido che React segnalava in console. Ora è un fratello che prende il nome dal titolo.
     */
    it("non annida link e pulsanti del titolo nel pulsante che apre la scheda", async () => {
        const onRowOpen = vi.fn();
        const onTitleButton = vi.fn();
        renderCards({
            onRowOpen,
            columns: [
                {
                    key: "firstName",
                    header: "Nome",
                    cardSlot: "title",
                    render: (row) => (
                        <button type="button" onClick={onTitleButton}>
                            {row.firstName}
                        </button>
                    ),
                },
                { key: "email", header: "Email", render: (row) => row.email },
            ],
        });
        const [mario] = screen.getAllByRole("article");

        expect(mario.querySelector("button button")).toBeNull();
        // Due pulsanti "Mario": quello del titolo e quello che apre la scheda, col nome preso dal titolo.
        const [titleButton, open] = within(mario).getAllByRole("button", { name: "Mario" });
        expect(titleButton).toHaveTextContent("Mario");
        expect(open).toHaveAttribute("aria-labelledby", within(mario).getByRole("heading").id);

        await userEvent.click(within(mario).getByText("Mario"));
        expect(onTitleButton).toHaveBeenCalledTimes(1);
        expect(onRowOpen).not.toHaveBeenCalled();

        await userEvent.click(open);
        expect(onRowOpen).toHaveBeenCalledWith(rows[0]);
    });

    it("compone il titolo con le colonne 'title' e mette l'ID sopra", () => {
        renderCards();
        const [mario, anna] = screen.getAllByRole("article");

        // `h2`: sotto l'`h1` della pagina, senza saltare un livello.
        expect(within(mario).getByRole("heading", { level: 2 })).toHaveTextContent("Mario Rossi");
        expect(within(mario).getByText("#1")).toBeInTheDocument();
        // Il segnaposto "-" di un cognome assente non finisce nel titolo.
        expect(within(anna).getByRole("heading")).toHaveTextContent(/^Anna$/);
    });

    it("mostra lo stato nel badge, con l'intestazione per gli screen reader", () => {
        renderCards();
        const [mario] = screen.getAllByRole("article");

        expect(within(mario).getByText("Stato:")).toHaveClass("sr-only");
        expect(within(mario).getByText("Aperto")).toBeInTheDocument();
    });

    it("elenca le altre colonne come dettagli, con le azioni in fondo", () => {
        renderCards();
        const [mario] = screen.getAllByRole("article");

        expect(within(mario).getByText("Email")).toBeInTheDocument();
        expect(within(mario).getByText("mario@example.com")).toBeInTheDocument();
        expect(within(mario).getByRole("button", { name: "Apri 1" })).toBeInTheDocument();
    });

    it("nasconde i dettagli secondari finché la scheda non si apre", () => {
        renderCards({
            columns: [
                ...columns.filter((column) => column.key !== "actions"),
                { key: "note", header: "Note", cardCollapsed: true, render: () => "da richiamare" },
            ],
        });
        const [mario] = screen.getAllByRole("article");
        const toggle = within(mario).getByRole("button", { name: "Altri dettagli (1)" });

        expect(within(mario).queryByText("da richiamare")).not.toBeInTheDocument();
        expect(within(mario).getByText("mario@example.com")).toBeInTheDocument();
        expect(toggle).toHaveAttribute("aria-expanded", "false");

        fireEvent.click(toggle);

        expect(within(mario).getByText("da richiamare")).toBeInTheDocument();
        expect(toggle).toHaveAttribute("aria-expanded", "true");
    });

    it("nella scheda usa 'cardRender' al posto di 'render' e mette «Creato il» fra gli altri dettagli", () => {
        renderCards({
            columns: [
                ...columns.filter((column) => column.key !== "actions"),
                { key: "phone", header: "Telefono", render: () => "081 123", cardRender: () => "chiama 081 123" },
                { key: "createdAt", header: "Creato il", render: () => "01/12/2026" },
            ],
        });
        const [mario] = screen.getAllByRole("article");

        expect(within(mario).getByText("chiama 081 123")).toBeInTheDocument();
        expect(within(mario).queryByText("01/12/2026")).not.toBeInTheDocument();

        fireEvent.click(within(mario).getByRole("button", { name: "Altri dettagli (1)" }));

        expect(within(mario).getByText("01/12/2026")).toBeInTheDocument();
    });

    it("toglie una riga dalla sola scheda in cui 'cardHiddenWhen' è vero", () => {
        renderCards({
            columns: [
                ...columns.filter((column) => column.key !== "actions"),
                {
                    key: "warning",
                    header: "Avviso",
                    cardHiddenWhen: (row) => row.id !== 1,
                    render: (row) => `avviso ${row.id}`,
                },
            ],
        });
        const [mario, anna] = screen.getAllByRole("article");

        expect(within(mario).getByText("Avviso")).toBeInTheDocument();
        expect(within(mario).getByText("avviso 1")).toBeInTheDocument();
        expect(within(anna).queryByText("Avviso")).not.toBeInTheDocument();
    });

    it("senza dettagli secondari non mostra il comando per aprire la scheda", () => {
        renderCards();

        expect(screen.queryByRole("button", { name: /dettagli/ })).not.toBeInTheDocument();
    });

    it("senza colonne titolo intitola la scheda con l'ID", () => {
        renderCards({ columns: columns.filter((column) => column.key === "id" || column.key === "email") });

        expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["#1", "#2"]);
    });

    it("mostra il vuoto e lo scheletro", () => {
        const { rerender } = renderCards({ rows: [] });
        expect(screen.getByText("Nessun elemento.")).toBeInTheDocument();

        rerender(
            <EntityCardList<Row>
                columns={columns}
                rows={[]}
                getRowKey={(row) => row.id}
                emptyMessage="Nessun elemento."
                isInitialLoading
                skeletonCardCount={2}
            />
        );
        expect(screen.queryByText("Nessun elemento.")).not.toBeInTheDocument();
        expect(document.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    });
});

describe("EntityTable: selezione multipla", () => {
    /** Una tabella con lo stato della selezione tenuto qui, come lo tiene la pagina. */
    const SelectableTable = ({
        initial = [],
        onChange,
        tableRows = rows,
    }: {
        initial?: number[];
        onChange?: (keys: Set<React.Key>) => void;
        tableRows?: Row[];
    }) => {
        const [selected, setSelected] = useState<ReadonlySet<React.Key>>(new Set(initial));

        return (
            <EntityTable<Row>
                tableKey="test-selection"
                columns={columns}
                rows={tableRows}
                getRowKey={(row) => row.id}
                emptyMessage="Nessun elemento."
                selectedKeys={selected}
                onSelectedKeysChange={(keys) => {
                    setSelected(keys);
                    onChange?.(keys);
                }}
                getRowSelectionLabel={(row) => `Seleziona ${row.firstName}`}
            />
        );
    };

    const renderSelectable = (props: Parameters<typeof SelectableTable>[0] = {}) =>
        render(<SelectableTable {...props} />, { wrapper: TestProviders });

    it("senza le prop di selezione non compaiono caselle", () => {
        renderTable();

        expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    });

    it("la casella davanti alla riga la seleziona e la deseleziona, e comunica la scelta", async () => {
        const onChange = vi.fn();
        renderSelectable({ onChange });
        const table = screen.getByRole("table");

        await userEvent.click(within(table).getByRole("checkbox", { name: "Seleziona Mario" }));
        expect(onChange).toHaveBeenLastCalledWith(new Set([1]));
        expect(within(table).getByRole("checkbox", { name: "Seleziona Mario" })).toBeChecked();
        expect(within(table).getByRole("checkbox", { name: "Seleziona Anna" })).not.toBeChecked();

        await userEvent.click(within(table).getByRole("checkbox", { name: "Seleziona Mario" }));
        expect(onChange).toHaveBeenLastCalledWith(new Set());
    });

    it("la casella nell'intestazione seleziona e deseleziona tutte le righe", async () => {
        const onChange = vi.fn();
        renderSelectable({ onChange });
        const table = screen.getByRole("table");

        await userEvent.click(within(table).getByRole("checkbox", { name: "Seleziona tutte le righe" }));
        expect(onChange).toHaveBeenLastCalledWith(new Set([1, 2]));

        await userEvent.click(within(table).getByRole("checkbox", { name: "Seleziona tutte le righe" }));
        expect(onChange).toHaveBeenLastCalledWith(new Set());
    });

    it("con una selezione parziale la casella «tutte» è indeterminata e un clic le seleziona tutte", async () => {
        const onChange = vi.fn();
        renderSelectable({ initial: [1], onChange });
        const table = screen.getByRole("table");

        expect(within(table).getByRole("checkbox", { name: "Seleziona tutte le righe" })).toHaveAttribute(
            "aria-checked",
            "mixed"
        );

        await userEvent.click(within(table).getByRole("checkbox", { name: "Seleziona tutte le righe" }));
        expect(onChange).toHaveBeenLastCalledWith(new Set([1, 2]));
    });

    it("la colonna delle caselle sta fuori da `columns`: le altre intestazioni restano quelle di sempre", () => {
        renderSelectable();
        const table = screen.getByRole("table");

        expect(
            within(table)
                .getAllByRole("columnheader")
                .map((header) => header.textContent)
        ).toEqual(["", "ID", "Nome", "Cognome", "Stato", "Email", "Azioni"]);
    });

    it("la riga ridisegna la sua casella quando cambia la selezione (confronto del memo)", async () => {
        renderSelectable({ initial: [2] });
        const table = screen.getByRole("table");

        expect(within(table).getByRole("checkbox", { name: "Seleziona Anna" })).toBeChecked();
        expect(within(table).getByRole("checkbox", { name: "Seleziona Mario" })).not.toBeChecked();

        await userEvent.click(within(table).getByRole("checkbox", { name: "Seleziona Mario" }));

        expect(within(table).getByRole("checkbox", { name: "Seleziona Mario" })).toBeChecked();
        expect(within(table).getByRole("checkbox", { name: "Seleziona Anna" })).toBeChecked();
    });

    it("su mobile ogni scheda ha la sua casella, nell'intestazione", async () => {
        const onChange = vi.fn();
        renderSelectable({ onChange });
        const cards = screen.getAllByRole("article");

        expect(within(cards[0]).getByRole("checkbox", { name: "Seleziona Mario" })).toBeInTheDocument();

        await userEvent.click(within(cards[1]).getByRole("checkbox", { name: "Seleziona Anna" }));
        expect(onChange).toHaveBeenLastCalledWith(new Set([2]));
        expect(within(screen.getAllByRole("article")[1]).getByRole("checkbox")).toBeChecked();
    });

    it("senza righe la casella «tutte» è spenta e il messaggio copre anche la colonna delle caselle", () => {
        renderSelectable({ tableRows: [] });
        const table = screen.getByRole("table");

        expect(within(table).getByRole("checkbox", { name: "Seleziona tutte le righe" })).toBeDisabled();
        expect(within(table).getByText("Nessun elemento.").closest("td")).toHaveAttribute("colspan", "7");
    });
});

describe("EntityTable: tastiera con tabindex roving", () => {
    const manyRows: Row[] = Array.from({ length: 5 }, (_, index) => ({
        id: index + 1,
        firstName: `Nome${index + 1}`,
        lastName: null,
        status: "Aperto",
        email: `n${index + 1}@example.com`,
    }));
    const bodyRows = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);

    it("una sola riga è raggiungibile con Tab, con i soli pulsanti di quella riga", () => {
        renderTable({ rows: manyRows, onRowOpen: vi.fn() });
        const tabbable = bodyRows().filter((row) => row.getAttribute("tabindex") === "0");

        expect(tabbable).toEqual([bodyRows()[0]]);
        expect(within(bodyRows()[0]).getByRole("button", { name: "Modifica 1" })).not.toHaveAttribute("tabindex", "-1");

        for (const row of bodyRows().slice(1)) {
            expect(row).toHaveAttribute("tabindex", "-1");
            expect(within(row).getByRole("button")).toHaveAttribute("tabindex", "-1");
        }
    });

    it("descrive la tastiera una sola volta, sulla tabella", () => {
        renderTable({ rows: manyRows, onRowOpen: vi.fn() });
        const table = screen.getByRole("table");

        expect(table).toHaveAccessibleDescription(/frecce per spostarti tra le righe, Invio per aprire/);
    });

    it("Giù, Su, Fine e Home spostano il focus tra le righe", async () => {
        renderTable({ rows: manyRows, onRowOpen: vi.fn() });
        bodyRows()[0].focus();

        await userEvent.keyboard("{ArrowDown}");
        expect(bodyRows()[1]).toHaveFocus();
        // La riga a fuoco diventa l'unica raggiungibile con Tab.
        expect(bodyRows()[1]).toHaveAttribute("tabindex", "0");
        expect(bodyRows()[0]).toHaveAttribute("tabindex", "-1");
        // I suoi pulsanti tornano nell'ordine di Tab di serie (nessun tabindex).
        expect(within(bodyRows()[1]).getByRole("button")).not.toHaveAttribute("tabindex");

        await userEvent.keyboard("{ArrowUp}{ArrowUp}");
        expect(bodyRows()[0]).toHaveFocus();

        await userEvent.keyboard("{End}");
        expect(bodyRows()[4]).toHaveFocus();

        await userEvent.keyboard("{ArrowDown}");
        expect(bodyRows()[4]).toHaveFocus();

        await userEvent.keyboard("{Home}");
        expect(bodyRows()[0]).toHaveFocus();
    });

    it("Invio apre la riga a fuoco", async () => {
        const onRowOpen = vi.fn();
        renderTable({ rows: manyRows, onRowOpen });
        bodyRows()[0].focus();

        await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");

        expect(onRowOpen).toHaveBeenCalledWith(manyRows[2]);
    });

    it("Tab entra nei pulsanti della riga attiva e Maiusc+Tab torna alla riga; Destra e Sinistra fanno lo stesso", async () => {
        renderTable({ rows: manyRows, onRowOpen: vi.fn() });
        bodyRows()[0].focus();

        await userEvent.tab();
        expect(within(bodyRows()[0]).getByRole("button", { name: "Modifica 1" })).toHaveFocus();

        await userEvent.tab({ shift: true });
        expect(bodyRows()[0]).toHaveFocus();

        await userEvent.keyboard("{ArrowRight}");
        expect(within(bodyRows()[0]).getByRole("button", { name: "Modifica 1" })).toHaveFocus();

        await userEvent.keyboard("{ArrowLeft}");
        expect(bodyRows()[0]).toHaveFocus();
    });

    it("dopo la riga attiva Tab esce dalla tabella senza passare dalle altre righe", async () => {
        renderTable({ rows: manyRows, onRowOpen: vi.fn() });
        bodyRows()[0].focus();

        await userEvent.tab();
        await userEvent.tab();

        expect(bodyRows().some((row) => row.contains(document.activeElement))).toBe(false);
    });

    it("il focus su un pulsante di un'altra riga la rende quella attiva", () => {
        renderTable({ rows: manyRows, onRowOpen: vi.fn() });

        act(() => within(bodyRows()[3]).getByRole("button", { name: "Modifica 4" }).focus());

        expect(bodyRows()[3]).toHaveAttribute("tabindex", "0");
        expect(bodyRows()[0]).toHaveAttribute("tabindex", "-1");
    });

    it("senza onRowOpen le righe non diventano punti di sosta", () => {
        renderTable({ rows: manyRows });

        expect(bodyRows()[0]).not.toHaveAttribute("tabindex");
        expect(within(bodyRows()[1]).getByRole("button")).not.toHaveAttribute("tabindex");
    });
});
