import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLatestRequest } from "./useLatestRequest";

describe("useLatestRequest", () => {
    it("una richiesta nuova annulla e scarta quella precedente", () => {
        const { result } = renderHook(() => useLatestRequest());

        const first = result.current();
        expect(first.isCurrent()).toBe(true);

        const second = result.current();

        expect(first.signal.aborted).toBe(true);
        expect(first.isCurrent()).toBe(false);
        expect(second.signal.aborted).toBe(false);
        expect(second.isCurrent()).toBe(true);
    });

    it("allo smontaggio annulla la richiesta in volo, che non conta più come la più recente", () => {
        const { result, unmount } = renderHook(() => useLatestRequest());
        const request = result.current();

        unmount();

        expect(request.signal.aborted).toBe(true);
        // Altrimenti l'annullamento passerebbe per un errore di rete e mostrerebbe un avviso.
        expect(request.isCurrent()).toBe(false);
    });

    it("la funzione è stabile fra un render e l'altro", () => {
        const { result, rerender } = renderHook(() => useLatestRequest());
        const first = result.current;

        rerender();

        expect(result.current).toBe(first);
    });
});
