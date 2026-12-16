import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { usePaginatedRows } from "./usePaginatedRows";
import type { PaginatedResponse } from "@/lib/api/client";

const toastError = vi.fn();

vi.mock("sonner", () => ({
    toast: {
        error: (...args: unknown[]) => toastError(...args),
    },
}));

type Row = { id: number; name: string };

const buildResponse = (items: Row[]): PaginatedResponse<Row> => ({
    items,
    totalItems: items.length,
    page: 1,
    pageSize: 10,
    totalPages: 1,
});

/** Promise che il test risolve quando vuole, per controllare l'ordine di arrivo. */
const createDeferred = <T>() => {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });

    return { promise, resolve, reject };
};

beforeEach(() => {
    toastError.mockClear();
});

describe("usePaginatedRows", () => {
    it("carica le righe al montaggio ed espone i totali della risposta", async () => {
        const fetchRows = vi.fn().mockResolvedValue({
            items: [{ id: 1, name: "Mario" }],
            totalItems: 42,
            page: 1,
            pageSize: 10,
            totalPages: 5,
        });

        const { result } = renderHook(() =>
            usePaginatedRows<Row>({
                fetchRows,
                queryKey: [1],
                errorMessage: "Errore",
            })
        );

        expect(result.current.isLoading).toBe(true);

        await waitFor(() => {
            expect(result.current.isLoading).toBe(false);
        });

        expect(result.current.rows).toEqual([{ id: 1, name: "Mario" }]);
        expect(result.current.totalItems).toBe(42);
        expect(result.current.totalPages).toBe(5);
    });

    /**
     * È la ragione per cui questo hook esiste: digitando in fretta nella ricerca partono
     * più richieste e le risposte possono tornare in ordine diverso da quello di
     * partenza. Senza la guardia sull'id, la risposta vecchia che arriva per ultima
     * sovrascrive la tabella con dati non più corrispondenti a ciò che è scritto nel
     * campo di ricerca.
     */
    it("scarta la risposta di una richiesta superata da una più recente", async () => {
        const first = createDeferred<PaginatedResponse<Row>>();
        const second = createDeferred<PaginatedResponse<Row>>();
        const fetchRows = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

        const { result } = renderHook(() =>
            usePaginatedRows<Row>({
                fetchRows,
                queryKey: [],
                errorMessage: "Errore",
            })
        );

        // Seconda richiesta partita mentre la prima è ancora in volo.
        await act(async () => {
            void result.current.reload();
        });

        expect(fetchRows).toHaveBeenCalledTimes(2);

        // La più recente risponde per prima...
        await act(async () => {
            second.resolve(buildResponse([{ id: 2, name: "Recente" }]));
            await second.promise;
        });

        // ...e la vecchia arriva dopo: non deve avere effetto.
        await act(async () => {
            first.resolve(buildResponse([{ id: 1, name: "Obsoleto" }]));
            await first.promise;
        });

        expect(result.current.rows).toEqual([{ id: 2, name: "Recente" }]);
        expect(result.current.isLoading).toBe(false);
    });

    it("non mostra l'errore di una richiesta già superata", async () => {
        const first = createDeferred<PaginatedResponse<Row>>();
        const second = createDeferred<PaginatedResponse<Row>>();
        const fetchRows = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

        const { result } = renderHook(() =>
            usePaginatedRows<Row>({
                fetchRows,
                queryKey: [],
                errorMessage: "Caricamento non riuscito",
            })
        );

        await act(async () => {
            void result.current.reload();
        });

        await act(async () => {
            second.resolve(buildResponse([{ id: 2, name: "Recente" }]));
            await second.promise;
        });

        await act(async () => {
            first.reject(new Error("boom"));
            await first.promise.catch(() => undefined);
        });

        expect(toastError).not.toHaveBeenCalled();
        expect(result.current.rows).toEqual([{ id: 2, name: "Recente" }]);
    });

    it("segnala l'errore della richiesta corrente", async () => {
        const fetchRows = vi.fn().mockRejectedValue(new Error("rete non raggiungibile"));

        const { result } = renderHook(() =>
            usePaginatedRows<Row>({
                fetchRows,
                queryKey: [],
                errorMessage: "Caricamento non riuscito",
            })
        );

        await waitFor(() => {
            expect(toastError).toHaveBeenCalledWith("rete non raggiungibile");
        });

        expect(result.current.rows).toEqual([]);
        expect(result.current.isLoading).toBe(false);
    });

    /**
     * Lista che non si è potuta leggere ≠ lista vuota: con il solo toast, sparito il toast la
     * tabella diceva "Nessun … disponibile.". `error` porta il messaggio della pagina, e una
     * risposta buona (il "Riprova") lo azzera.
     */
    it("espone l'errore finché una ricarica non va a buon fine", async () => {
        const fetchRows = vi
            .fn()
            .mockRejectedValueOnce(new Error("rete non raggiungibile"))
            .mockResolvedValueOnce(buildResponse([{ id: 1, name: "Mario" }]));

        const { result } = renderHook(() =>
            usePaginatedRows<Row>({
                fetchRows,
                queryKey: [],
                errorMessage: "Impossibile caricare i report",
            })
        );

        expect(result.current.error).toBeNull();

        await waitFor(() => {
            expect(result.current.error).toBe("Impossibile caricare i report");
        });
        expect(result.current.isInitialLoading).toBe(false);

        await act(async () => {
            await result.current.reload();
        });

        expect(result.current.error).toBeNull();
        expect(result.current.rows).toEqual([{ id: 1, name: "Mario" }]);
    });

    it("ricarica quando cambia la queryKey", async () => {
        const fetchRows = vi.fn().mockResolvedValue(buildResponse([{ id: 1, name: "A" }]));

        const { rerender } = renderHook(
            ({ search }: { search: string }) =>
                usePaginatedRows<Row>({
                    fetchRows,
                    queryKey: [search],
                    errorMessage: "Errore",
                }),
            { initialProps: { search: "mar" } }
        );

        await waitFor(() => {
            expect(fetchRows).toHaveBeenCalledTimes(1);
        });

        rerender({ search: "mario" });

        await waitFor(() => {
            expect(fetchRows).toHaveBeenCalledTimes(2);
        });

        // Stessa chiave: nessuna richiesta aggiuntiva.
        rerender({ search: "mario" });
        expect(fetchRows).toHaveBeenCalledTimes(2);
    });

    /**
     * La guardia sull'id basta alla correttezza, ma lascia il server a macinare richieste
     * che nessuno leggerà. Qui si verifica che la richiesta superata venga annullata per
     * davvero, cioè che il suo signal risulti abortito.
     */
    it("annulla la richiesta superata da una più recente", async () => {
        const signals: AbortSignal[] = [];
        const first = createDeferred<PaginatedResponse<Row>>();
        const second = createDeferred<PaginatedResponse<Row>>();
        const fetchRows = vi.fn().mockImplementation((signal: AbortSignal) => {
            signals.push(signal);
            return signals.length === 1 ? first.promise : second.promise;
        });

        const { result } = renderHook(() =>
            usePaginatedRows<Row>({
                fetchRows,
                queryKey: [],
                errorMessage: "Errore",
            })
        );

        await act(async () => {
            void result.current.reload();
        });

        expect(signals).toHaveLength(2);
        expect(signals[0].aborted).toBe(true);
        expect(signals[1].aborted).toBe(false);

        await act(async () => {
            second.resolve(buildResponse([{ id: 2, name: "Recente" }]));
            await second.promise;
        });

        expect(result.current.rows).toEqual([{ id: 2, name: "Recente" }]);
    });

    /**
     * Cambiare pagina mentre una lista sta caricando annulla la richiesta in volo, che *è*
     * ancora la più recente: senza il controllo su `signal.aborted` l'annullamento sarebbe
     * scambiato per un errore di rete e comparirebbe un avviso rosso a schermo.
     */
    it("non segnala come errore la richiesta annullata allo smontaggio", async () => {
        const signals: AbortSignal[] = [];
        const pending = createDeferred<PaginatedResponse<Row>>();
        const fetchRows = vi.fn().mockImplementation((signal: AbortSignal) => {
            signals.push(signal);
            return pending.promise;
        });

        const { unmount } = renderHook(() =>
            usePaginatedRows<Row>({
                fetchRows,
                queryKey: [],
                errorMessage: "Caricamento non riuscito",
            })
        );

        await waitFor(() => {
            expect(fetchRows).toHaveBeenCalledTimes(1);
        });

        unmount();

        expect(signals[0].aborted).toBe(true);

        await act(async () => {
            pending.reject(new Error("richiesta annullata"));
            await pending.promise.catch(() => undefined);
        });

        expect(toastError).not.toHaveBeenCalled();
    });

    describe("onPageOutOfRange", () => {
        /**
         * Il difetto che questa opzione corregge (D11): eliminare l'unica riga dell'ultima
         * pagina lascia la tabella vuota su una pagina che non esiste più, e con
         * `totalPages <= 1` l'impaginazione sparisce — da lì non si torna indietro da soli.
         */
        it("avvisa con l'ultima pagina valida quando quella richiesta la supera", async () => {
            const fetchRows = vi.fn().mockResolvedValue({
                items: [],
                totalItems: 8,
                page: 3,
                pageSize: 4,
                totalPages: 2,
            });
            const onPageOutOfRange = vi.fn();

            renderHook(() =>
                usePaginatedRows<Row>({
                    fetchRows,
                    queryKey: [3],
                    errorMessage: "Errore",
                    page: 3,
                    onPageOutOfRange,
                })
            );

            await waitFor(() => {
                expect(onPageOutOfRange).toHaveBeenCalledWith(2);
            });
        });

        it("non avvisa quando la pagina richiesta è ancora valida", async () => {
            const fetchRows = vi.fn().mockResolvedValue(buildResponse([{ id: 1, name: "Mario" }]));
            const onPageOutOfRange = vi.fn();

            const { result } = renderHook(() =>
                usePaginatedRows<Row>({
                    fetchRows,
                    queryKey: [1],
                    errorMessage: "Errore",
                    page: 1,
                    onPageOutOfRange,
                })
            );

            await waitFor(() => expect(result.current.isLoading).toBe(false));

            expect(onPageOutOfRange).not.toHaveBeenCalled();
        });

        it("resta retrocompatibile: senza `page` non guarda mai `totalPages`", async () => {
            const fetchRows = vi.fn().mockResolvedValue({
                items: [],
                totalItems: 8,
                page: 3,
                pageSize: 4,
                totalPages: 2,
            });

            const { result } = renderHook(() =>
                usePaginatedRows<Row>({
                    fetchRows,
                    queryKey: [],
                    errorMessage: "Errore",
                })
            );

            await waitFor(() => expect(result.current.isLoading).toBe(false));

            expect(result.current.totalPages).toBe(2);
        });
    });
});

describe("usePaginatedRows: modalità accumula", () => {
    const rowsFrom = (from: number, count: number): Row[] =>
        Array.from({ length: count }, (_, index) => ({ id: from + index, name: `Riga ${from + index}` }));

    const respond = (items: Row[], totalItems: number): PaginatedResponse<Row> => ({
        items,
        totalItems,
        page: 1,
        pageSize: items.length,
        totalPages: 1,
    });

    /** Un hook montato come lo monta una pagina: la chiave dipende dalla pagina dell'indirizzo e dal filtro. */
    const renderAccumulating = (
        fetchRows: (
            signal: AbortSignal,
            override?: { page: number; pageSize: number }
        ) => Promise<PaginatedResponse<Row>>,
        initial: { urlPage?: number; filter?: string } = {}
    ) => {
        const setUrlPage = vi.fn();
        const hook = renderHook(
            ({ urlPage, filter }) =>
                usePaginatedRows<Row>({
                    fetchRows,
                    // Come le pagine: la dimensione chiesta cresce con la pagina dell'indirizzo.
                    queryKey: [urlPage, filter],
                    errorMessage: "Errore",
                    accumulate: { chunk: 100, urlPage, setUrlPage },
                }),
            { initialProps: { urlPage: initial.urlPage ?? 1, filter: initial.filter ?? "" } }
        );

        return { ...hook, setUrlPage };
    };

    it("al montaggio non passa override: valgono i parametri del chiamante (pagina * blocco)", async () => {
        const fetchRows = vi.fn().mockResolvedValue(respond(rowsFrom(1, 300), 1000));
        const { result } = renderAccumulating(fetchRows, { urlPage: 3 });

        await waitFor(() => expect(result.current.rows).toHaveLength(300));

        expect(fetchRows).toHaveBeenCalledTimes(1);
        expect(fetchRows.mock.calls[0][1]).toBeUndefined();
        expect(result.current.loadMore).toMatchObject({ hasMore: true, loaded: 300 });
    });

    it("loadMore chiede la pagina successiva di un blocco, accoda senza duplicati e aggiorna la pagina senza rifare la richiesta", async () => {
        const fetchRows = vi
            .fn()
            .mockResolvedValueOnce(respond(rowsFrom(1, 100), 250))
            // Nel frattempo è nata una riga: il blocco successivo ripete l'ultima già caricata.
            .mockResolvedValueOnce(respond(rowsFrom(100, 100), 251));
        const { result, rerender, setUrlPage } = renderAccumulating(fetchRows);

        await waitFor(() => expect(result.current.rows).toHaveLength(100));

        await act(async () => {
            await result.current.loadMore?.onLoadMore();
        });

        expect(fetchRows).toHaveBeenLastCalledWith(expect.any(AbortSignal), { page: 2, pageSize: 100 });
        expect(result.current.rows.map((row) => row.id)).toEqual(Array.from({ length: 199 }, (_, index) => index + 1));
        expect(result.current.totalItems).toBe(251);
        expect(setUrlPage).toHaveBeenCalledWith(2);

        // L'indirizzo ora dice pagina 2: la chiave cambia ma le righe sono già in tabella.
        rerender({ urlPage: 2, filter: "" });
        await act(async () => {});

        expect(fetchRows).toHaveBeenCalledTimes(2);
        expect(result.current.rows).toHaveLength(199);
    });

    // Scorrendo veloce due blocchi arrivano prima che l'indirizzo si aggiorni: la pagina 3 non è una
    // navigazione dell'utente, e non deve ricaricare 300 righe da capo (visto nei test del browser).
    it("due blocchi arrivati prima che l'indirizzo si aggiorni non fanno ricaricare la lista", async () => {
        const fetchRows = vi
            .fn()
            .mockResolvedValueOnce(respond(rowsFrom(1, 100), 350))
            .mockResolvedValueOnce(respond(rowsFrom(101, 100), 350))
            .mockResolvedValueOnce(respond(rowsFrom(201, 100), 350));
        const { result, rerender } = renderAccumulating(fetchRows);

        await waitFor(() => expect(result.current.rows).toHaveLength(100));

        await act(async () => {
            await result.current.loadMore?.onLoadMore();
            await result.current.loadMore?.onLoadMore();
        });
        expect(result.current.rows).toHaveLength(300);

        // L'indirizzo arriva in ritardo, una pagina alla volta.
        rerender({ urlPage: 2, filter: "" });
        await act(async () => {});
        rerender({ urlPage: 3, filter: "" });
        await act(async () => {});

        expect(fetchRows).toHaveBeenCalledTimes(3);
        expect(result.current.rows).toHaveLength(300);

        // Una pagina che l'app non ha scritto (l'utente torna indietro) ricarica come sempre.
        fetchRows.mockResolvedValueOnce(respond(rowsFrom(1, 100), 350));
        rerender({ urlPage: 1, filter: "" });
        await waitFor(() => expect(fetchRows).toHaveBeenCalledTimes(4));
    });

    it("se l'indirizzo salta direttamente all'ultimo blocco, le pagine intermedie non restano in sospeso", async () => {
        const fetchRows = vi
            .fn()
            .mockResolvedValueOnce(respond(rowsFrom(1, 100), 350))
            .mockResolvedValueOnce(respond(rowsFrom(101, 100), 350))
            .mockResolvedValueOnce(respond(rowsFrom(201, 100), 350));
        const { result, rerender } = renderAccumulating(fetchRows);

        await waitFor(() => expect(result.current.rows).toHaveLength(100));
        await act(async () => {
            await result.current.loadMore?.onLoadMore();
            await result.current.loadMore?.onLoadMore();
        });

        // React Router ha unito i due aggiornamenti: arriva solo la pagina 3.
        rerender({ urlPage: 3, filter: "" });
        await act(async () => {});
        expect(fetchRows).toHaveBeenCalledTimes(3);

        // Più tardi l'utente va davvero alla pagina 2: deve ricaricare.
        fetchRows.mockResolvedValueOnce(respond(rowsFrom(1, 200), 350));
        rerender({ urlPage: 2, filter: "" });
        await waitFor(() => expect(fetchRows).toHaveBeenCalledTimes(4));
    });

    it("non chiede altro quando le righe sono tutte", async () => {
        const fetchRows = vi.fn().mockResolvedValue(respond(rowsFrom(1, 40), 40));
        const { result } = renderAccumulating(fetchRows);

        await waitFor(() => expect(result.current.rows).toHaveLength(40));
        expect(result.current.loadMore?.hasMore).toBe(false);

        await act(async () => {
            await result.current.loadMore?.onLoadMore();
        });

        expect(fetchRows).toHaveBeenCalledTimes(1);
    });

    it("un filtro cambiato mentre arriva il blocco annulla l'accodamento", async () => {
        const more = createDeferred<PaginatedResponse<Row>>();
        const fetchRows = vi
            .fn()
            .mockResolvedValueOnce(respond(rowsFrom(1, 100), 500))
            .mockReturnValueOnce(more.promise)
            .mockResolvedValueOnce(respond(rowsFrom(1000, 100), 300));
        const { result, rerender, setUrlPage } = renderAccumulating(fetchRows);

        await waitFor(() => expect(result.current.rows).toHaveLength(100));

        let pending!: Promise<void>;
        act(() => {
            pending = Promise.resolve(result.current.loadMore?.onLoadMore());
        });
        await waitFor(() => expect(result.current.loadMore?.isLoading).toBe(true));

        const signal = fetchRows.mock.calls[1][0] as AbortSignal;
        rerender({ urlPage: 1, filter: "nuovo" });
        await waitFor(() => expect(result.current.rows[0]?.id).toBe(1000));
        expect(signal.aborted).toBe(true);

        // La risposta del blocco superato arriva tardi: non deve toccare la tabella.
        await act(async () => {
            more.resolve(respond(rowsFrom(101, 100), 500));
            await pending;
        });

        expect(result.current.rows).toHaveLength(100);
        expect(result.current.rows[0].id).toBe(1000);
        expect(setUrlPage).not.toHaveBeenCalled();
        expect(result.current.loadMore?.isLoading).toBe(false);
    });

    it("reload rifà la richiesta di tutte le righe già caricate, non solo del primo blocco", async () => {
        const fetchRows = vi
            .fn()
            .mockResolvedValueOnce(respond(rowsFrom(1, 100), 250))
            .mockResolvedValueOnce(respond(rowsFrom(101, 100), 250))
            .mockResolvedValueOnce(respond(rowsFrom(1, 200), 250));
        const { result } = renderAccumulating(fetchRows);

        await waitFor(() => expect(result.current.rows).toHaveLength(100));
        await act(async () => {
            await result.current.loadMore?.onLoadMore();
        });
        expect(result.current.rows).toHaveLength(200);

        await act(async () => {
            await result.current.reload();
        });

        expect(fetchRows).toHaveBeenLastCalledWith(expect.any(AbortSignal), { page: 1, pageSize: 200 });
        expect(result.current.rows).toHaveLength(200);
    });

    it("un blocco che non arriva lascia le righe, segnala l'errore e permette di riprovare", async () => {
        const fetchRows = vi
            .fn()
            .mockResolvedValueOnce(respond(rowsFrom(1, 100), 250))
            .mockRejectedValueOnce(new Error("rete"))
            .mockResolvedValueOnce(respond(rowsFrom(101, 100), 250));
        const { result } = renderAccumulating(fetchRows);

        await waitFor(() => expect(result.current.rows).toHaveLength(100));
        await act(async () => {
            await result.current.loadMore?.onLoadMore();
        });

        expect(result.current.rows).toHaveLength(100);
        expect(result.current.loadMore?.failed).toBe(true);
        expect(toastError).toHaveBeenCalled();

        await act(async () => {
            await result.current.loadMore?.onLoadMore();
        });

        expect(result.current.rows).toHaveLength(200);
        expect(result.current.loadMore?.failed).toBe(false);
    });
});
