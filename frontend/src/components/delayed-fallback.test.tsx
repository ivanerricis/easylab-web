import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DelayedFallback, { fallbackDelayMs } from "./delayed-fallback";

beforeEach(() => {
    vi.useFakeTimers();
});

afterEach(() => {
    vi.useRealTimers();
});

describe("DelayedFallback", () => {
    it("non mostra niente all'inizio e compare dopo il ritardo", () => {
        render(<DelayedFallback>Scheletro</DelayedFallback>);

        expect(screen.queryByText("Scheletro")).not.toBeInTheDocument();

        act(() => {
            vi.advanceTimersByTime(fallbackDelayMs - 1);
        });
        expect(screen.queryByText("Scheletro")).not.toBeInTheDocument();

        act(() => {
            vi.advanceTimersByTime(1);
        });
        expect(screen.getByText("Scheletro")).toBeInTheDocument();
    });

    it("se viene smontato prima non compare mai", () => {
        const { unmount } = render(<DelayedFallback>Scheletro</DelayedFallback>);

        unmount();

        expect(() => vi.advanceTimersByTime(fallbackDelayMs)).not.toThrow();
        expect(screen.queryByText("Scheletro")).not.toBeInTheDocument();
    });
});
