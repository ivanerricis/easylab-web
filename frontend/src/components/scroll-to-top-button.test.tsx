import { afterEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ScrollToTopButton from "./scroll-to-top-button";

const root = document.documentElement;

/** Una lista già scesa oltre la soglia, nel suo contenitore. */
const renderScrolledList = () => {
    const list = document.createElement("div");
    document.body.appendChild(list);
    list.scrollTop = 1000;

    render(<ScrollToTopButton getList={() => list} />);
    act(() => {
        list.dispatchEvent(new Event("scroll"));
    });

    return list;
};

afterEach(() => {
    root.removeAttribute("data-motion");
    vi.restoreAllMocks();
});

describe("ScrollToTopButton", () => {
    it("con le animazioni assenti la lista salta in cima subito, senza fotogrammi", async () => {
        root.setAttribute("data-motion", "off");
        const raf = vi.spyOn(window, "requestAnimationFrame");
        const list = renderScrolledList();

        await userEvent.click(await screen.findByRole("button", { name: "Torna in cima alla lista" }));

        expect(list.scrollTop).toBe(0);
        expect(raf).not.toHaveBeenCalled();
    });

    it("con le animazioni presenti la risalita passa dai fotogrammi", async () => {
        root.setAttribute("data-motion", "on");
        const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation(() => 1);
        const list = renderScrolledList();

        await userEvent.click(await screen.findByRole("button", { name: "Torna in cima alla lista" }));

        expect(raf).toHaveBeenCalled();
        expect(list.scrollTop).toBe(1000);
    });
});
