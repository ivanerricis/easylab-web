import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import TablePagination from "./table-pagination";

const setViewportWidth = (width: number) => {
    Object.defineProperty(window, "innerWidth", { value: width, configurable: true, writable: true });
};

afterEach(() => {
    setViewportWidth(1024);
});

const pageButtons = () =>
    screen.queryAllByRole("button", { name: /^Vai alla pagina \d+$/ }).map((button) => Number(button.textContent));

const renderPagination = (props: Partial<Parameters<typeof TablePagination>[0]> = {}) =>
    render(
        <TablePagination
            currentPage={1}
            totalPages={10}
            totalItems={100}
            pageSize={10}
            onPageChange={() => {}}
            {...props}
        />
    );

describe("TablePagination: forma compatta in base al proprio spazio", () => {
    /**
     * A 768px di finestra con la barra laterale aperta il controllo è largo 488px: la soglia di
     * finestra lo lasciava in forma estesa e "Visualizzati 1-10 di N" finiva schiacciato a zero.
     */
    it("in un contenitore stretto passa alla forma compatta anche su una finestra larga", () => {
        setViewportWidth(1024);
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 488 } as DOMRect);

        renderPagination();

        expect(screen.getByRole("status")).toHaveTextContent(/^1-10 di 100$/);
        expect(pageButtons()).toEqual([]);
        expect(screen.getByText("1/10")).toBeInTheDocument();
        vi.restoreAllMocks();
    });

    it("con spazio a sufficienza resta estesa", () => {
        setViewportWidth(1024);
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ width: 900 } as DOMRect);

        renderPagination();

        expect(screen.getByRole("status")).toHaveTextContent("Visualizzati 1-10 di 100");
        expect(pageButtons()).toEqual([1, 2, 3, 10]);
        vi.restoreAllMocks();
    });
});

describe("TablePagination", () => {
    it("non disegna nulla quando non ci sono risultati", () => {
        const { container } = renderPagination({ totalItems: 0, totalPages: 0 });

        expect(container).toBeEmptyDOMElement();
    });

    it("annuncia l'intervallo mostrato, con l'ultima pagina parziale", () => {
        renderPagination({ currentPage: 3, totalPages: 3, totalItems: 25 });

        expect(screen.getByRole("status")).toHaveTextContent("Visualizzati 21-25 di 25");
    });

    it("con poche pagine le mostra tutte", () => {
        renderPagination({ totalPages: 4, totalItems: 40 });

        expect(pageButtons()).toEqual([1, 2, 3, 4]);
    });

    it("con molte pagine abbrevia intorno a quella corrente", () => {
        renderPagination({ currentPage: 1 });

        expect(pageButtons()).toEqual([1, 2, 3, 10]);
    });

    it.each([
        [5, [1, 4, 5, 6, 10]],
        [9, [1, 8, 9, 10]],
    ])("alla pagina %i mostra %j", (currentPage, expected) => {
        renderPagination({ currentPage });

        expect(pageButtons()).toEqual(expected);
    });

    it("segna la pagina corrente e disabilita le frecce ai due estremi", () => {
        renderPagination({ currentPage: 1 });

        expect(screen.getByRole("button", { name: "Vai alla pagina 1" })).toHaveAttribute("aria-current", "page");
        expect(screen.getByRole("button", { name: "Vai alla pagina precedente" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Vai alla pagina successiva" })).toBeEnabled();
    });

    it("cambia pagina con i numeri e con le frecce", async () => {
        const onPageChange = vi.fn();
        renderPagination({ currentPage: 5, onPageChange });

        await userEvent.click(screen.getByRole("button", { name: "Vai alla pagina 6" }));
        await userEvent.click(screen.getByRole("button", { name: "Vai alla pagina successiva" }));
        await userEvent.click(screen.getByRole("button", { name: "Vai alla pagina precedente" }));

        expect(onPageChange.mock.calls).toEqual([[6], [6], [4]]);
    });

    it("con una sola pagina mostra solo il conteggio", () => {
        renderPagination({ totalPages: 1, totalItems: 7 });

        expect(screen.getByRole("status")).toHaveTextContent("Visualizzati 1-7 di 7");
        expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    });

    it("su schermi stretti mostra pagina/totale al posto dei numeri", () => {
        setViewportWidth(400);
        renderPagination({ currentPage: 4 });

        expect(pageButtons()).toEqual([]);
        expect(screen.getByText("4/10")).toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent(/^31-40 di 100$/);
    });

    it("sul telefono, con 'loadMore', mostra «Carica altri» al posto delle pagine", async () => {
        setViewportWidth(375);
        const onLoadMore = vi.fn();
        const { rerender } = renderPagination({
            currentPage: 3,
            loadMore: { hasMore: true, isLoading: false, failed: false, loaded: 30, onLoadMore },
        });

        expect(screen.getByRole("status")).toHaveTextContent(/^30 di 100$/);
        expect(screen.queryByText("3/10")).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Carica altri" }));
        expect(onLoadMore).toHaveBeenCalledTimes(1);

        // Caricate tutte: il pulsante sparisce.
        rerender(
            <TablePagination
                currentPage={10}
                totalPages={10}
                totalItems={100}
                pageSize={10}
                onPageChange={() => {}}
                loadMore={{ hasMore: false, isLoading: false, failed: false, loaded: 100, onLoadMore }}
            />
        );
        expect(screen.queryByRole("button", { name: "Carica altri" })).not.toBeInTheDocument();
    });

    it("da 640 px in su, senza 'loadMore', mostra le pagine", () => {
        setViewportWidth(700);
        renderPagination({ currentPage: 3 });

        expect(screen.queryByRole("button", { name: "Carica altri" })).not.toBeInTheDocument();
        expect(screen.getByRole("status")).toHaveTextContent("21-30 di 100");
    });

    it("mostra il selettore delle righe solo se il chiamante lo gestisce", async () => {
        const onPageSizeChange = vi.fn();
        const { rerender } = renderPagination();
        expect(screen.queryByRole("combobox", { name: "Righe per pagina" })).not.toBeInTheDocument();

        rerender(
            <TablePagination
                currentPage={1}
                totalPages={10}
                totalItems={100}
                pageSize={10}
                onPageChange={() => {}}
                onPageSizeChange={onPageSizeChange}
            />
        );

        await userEvent.click(screen.getByRole("combobox", { name: "Righe per pagina" }));
        await userEvent.click(screen.getByRole("option", { name: "50" }));

        // Il valore arriva come numero, non come la stringa del select.
        expect(onPageSizeChange).toHaveBeenCalledWith(50);
    });
});

describe("TablePagination: torna in cima con «Tutte» (card 96)", () => {
    const renderList = (pageSize: number) => {
        render(
            <div>
                <div data-testid="list">
                    <div data-slot="table-container" data-testid="scroller" />
                </div>
                <TablePagination
                    currentPage={1}
                    totalPages={1}
                    totalItems={3000}
                    pageSize={pageSize}
                    onPageChange={() => {}}
                />
            </div>
        );

        return screen.getByTestId("scroller");
    };

    const scrollTo = (element: HTMLElement, top: number) => {
        element.scrollTop = top;
        fireEvent.scroll(element);
    };

    it("compare dopo aver sceso la lista e la riporta in cima", async () => {
        const scroller = renderList(5000);
        expect(screen.queryByRole("button", { name: "Torna in cima alla lista" })).not.toBeInTheDocument();

        scrollTo(scroller, 1200);
        await userEvent.click(await screen.findByRole("button", { name: "Torna in cima alla lista" }));

        // Risale a fotogrammi (animazione propria), quindi non subito ma entro mezzo secondo.
        expect(scroller.scrollTop).toBeGreaterThan(0);
        await waitFor(() => expect(scroller.scrollTop).toBe(0), { timeout: 2000 });
    });

    it("con le pagine normali non c'è", () => {
        const scroller = renderList(50);

        scrollTo(scroller, 1200);

        expect(screen.queryByRole("button", { name: "Torna in cima alla lista" })).not.toBeInTheDocument();
    });
});

describe("TablePagination: righe che si accumulano con «Tutte»", () => {
    const loadMoreState = (
        overrides: Partial<NonNullable<Parameters<typeof TablePagination>[0]["loadMore"]>> = {}
    ) => ({
        hasMore: true,
        isLoading: false,
        failed: false,
        loaded: 100,
        onLoadMore: vi.fn(),
        ...overrides,
    });

    /** La lista con il suo contenitore che scorre: jsdom non ha layout, le misure si impostano a mano. */
    const renderList = (loadMore: ReturnType<typeof loadMoreState>) => {
        render(
            <div>
                <div data-testid="list">
                    <div data-slot="table-container" data-testid="scroller" />
                </div>
                <TablePagination
                    currentPage={1}
                    totalPages={1}
                    totalItems={1000}
                    pageSize={5000}
                    onPageChange={() => {}}
                    onPageSizeChange={() => {}}
                    loadMore={loadMore}
                />
            </div>
        );
        const list = screen.getByTestId("list");
        const scroller = screen.getByTestId("scroller");

        for (const element of [list, scroller]) {
            Object.defineProperty(element, "clientHeight", { value: 500, configurable: true });
        }

        Object.defineProperty(scroller, "scrollHeight", { value: 6000, configurable: true });
        Object.defineProperty(list, "scrollHeight", { value: 500, configurable: true });

        return scroller;
    };

    it("mostra «N di M» e il pulsante «Carica altri» anche sul desktop", async () => {
        const loadMore = loadMoreState();
        renderPagination({ pageSize: 5000, totalItems: 1000, loadMore });

        expect(screen.getByRole("status")).toHaveTextContent("100 di 1000");
        expect(screen.queryByRole("navigation")).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Carica altri" }));
        expect(loadMore.onLoadMore).toHaveBeenCalledTimes(1);
    });

    it("mentre arriva il blocco dice che sta caricando altre righe, e poi lo toglie", () => {
        const { rerender } = render(
            <TablePagination
                currentPage={1}
                totalPages={1}
                totalItems={1000}
                pageSize={5000}
                onPageChange={() => {}}
                loadMore={loadMoreState({ isLoading: true })}
            />
        );
        expect(screen.getByText("Caricamento altre righe…")).toBeInTheDocument();

        rerender(
            <TablePagination
                currentPage={1}
                totalPages={1}
                totalItems={1000}
                pageSize={5000}
                onPageChange={() => {}}
                loadMore={loadMoreState({ loaded: 200 })}
            />
        );
        expect(screen.queryByText("Caricamento altre righe…")).not.toBeInTheDocument();
    });

    it("chiede il blocco successivo quando si scorre vicino al fondo, non prima", () => {
        const loadMore = loadMoreState();
        const scroller = renderList(loadMore);

        // In cima la fine è lontana (6000 - 0 - 500 > 800): niente richiesta.
        fireEvent.scroll(scroller);
        expect(loadMore.onLoadMore).not.toHaveBeenCalled();

        scroller.scrollTop = 4800;
        fireEvent.scroll(scroller);
        expect(loadMore.onLoadMore).toHaveBeenCalledTimes(1);
    });

    it("non chiede da solo mentre carica, dopo un errore o quando le righe sono tutte", () => {
        for (const state of [{ isLoading: true }, { failed: true }, { hasMore: false }]) {
            const loadMore = loadMoreState(state);
            const scroller = renderList(loadMore);

            scroller.scrollTop = 5500;
            fireEvent.scroll(scroller);

            expect(loadMore.onLoadMore).not.toHaveBeenCalled();
            cleanup();
        }
    });
});
