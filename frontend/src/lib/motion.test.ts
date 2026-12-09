import { afterEach, describe, expect, it, vi } from "vitest";
import { prefersReducedMotion } from "./motion";

const root = document.documentElement;

const mockSystemReducesMotion = (reduces: boolean) => {
    vi.stubGlobal(
        "matchMedia",
        vi.fn((query: string) => ({ matches: reduces && query.includes("prefers-reduced-motion: reduce") }))
    );
};

afterEach(() => {
    root.removeAttribute("data-motion");
    vi.unstubAllGlobals();
});

describe("prefersReducedMotion", () => {
    it("Presenti: mai, anche se il sistema chiede di ridurre il movimento", () => {
        mockSystemReducesMotion(true);

        root.setAttribute("data-motion", "on");
        expect(prefersReducedMotion()).toBe(false);

        root.removeAttribute("data-motion");
        expect(prefersReducedMotion()).toBe(false);
    });

    it("Assenti: sempre, anche se il sistema non chiede niente", () => {
        mockSystemReducesMotion(false);
        root.setAttribute("data-motion", "off");

        expect(prefersReducedMotion()).toBe(true);
    });

    it("Sistema: segue la richiesta del sistema operativo", () => {
        root.setAttribute("data-motion", "system");

        mockSystemReducesMotion(true);
        expect(prefersReducedMotion()).toBe(true);

        mockSystemReducesMotion(false);
        expect(prefersReducedMotion()).toBe(false);
    });

    it("Sistema senza matchMedia: animazioni presenti", () => {
        vi.stubGlobal("matchMedia", undefined);
        root.setAttribute("data-motion", "system");

        expect(prefersReducedMotion()).toBe(false);
    });
});
