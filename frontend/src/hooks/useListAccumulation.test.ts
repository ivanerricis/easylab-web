import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { allTableRowsPageSize } from "@/lib/theme";
import { useListAccumulation } from "./useListAccumulation";

const setViewportWidth = (width: number) => {
    Object.defineProperty(window, "innerWidth", { value: width, configurable: true, writable: true });
};

afterEach(() => {
    setViewportWidth(1024);
});

describe("useListAccumulation", () => {
    it("con le righe per pagina normali sul desktop non accumula: pagina e dimensione restano quelle scelte", () => {
        const { result } = renderHook(() => useListAccumulation(3, 25, vi.fn(), { onPhone: true }));

        expect(result.current).toEqual({ fetchPage: 3, fetchPageSize: 25, accumulate: undefined });
    });

    it("con «Tutte» non manda mai 5000 al server: chiede i primi blocchi da 100", () => {
        const setPage = vi.fn();
        const { result } = renderHook(() => useListAccumulation(4, allTableRowsPageSize, setPage));

        expect(result.current.fetchPage).toBe(1);
        expect(result.current.fetchPageSize).toBe(400);
        expect(result.current.accumulate).toEqual({ chunk: 100, urlPage: 4, setUrlPage: setPage });
    });

    it("sul telefono accumula a blocchi di pageSize solo dove richiesto", () => {
        setViewportWidth(375);

        const phone = renderHook(() => useListAccumulation(3, 10, vi.fn(), { onPhone: true }));
        expect(phone.result.current).toMatchObject({ fetchPage: 1, fetchPageSize: 30 });
        expect(phone.result.current.accumulate?.chunk).toBe(10);

        const other = renderHook(() => useListAccumulation(3, 10, vi.fn()));
        expect(other.result.current).toMatchObject({ fetchPage: 3, fetchPageSize: 10, accumulate: undefined });
    });

    it("non supera il tetto del server ripristinando una pagina enorme", () => {
        const { result } = renderHook(() => useListAccumulation(900, allTableRowsPageSize, vi.fn()));

        expect(result.current.fetchPageSize).toBe(5000);
    });
});
