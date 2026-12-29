import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getListScrollContainers } from "@/lib/listScroll";
import { prefersReducedMotion } from "@/lib/motion";

/** Quanto bisogna essere scesi nella lista perché il pulsante compaia: circa una schermata di righe. */
const SHOW_AFTER_PX = 400;

/** Durata della risalita: abbastanza per vedere le righe scorrere, non tanto da far aspettare. */
const SCROLL_DURATION_MS = 450;

/**
 * Porta `element` a `scrollTop` 0 con un'animazione disegnata qui, fotogramma per fotogramma. Non
 * `scrollTo({ behavior: "smooth" })`: Chrome lo rende istantaneo quando il sistema chiede di
 * ridurre le animazioni, e su Windows succede appena si spengono gli effetti di animazione, cioè
 * proprio sul PC di chi l'ha chiesta (card 96). Con le animazioni assenti (Impostazioni > Tema, o
 * «Sistema» con il movimento ridotto) la lista salta in cima subito.
 */
const animateScrollToTop = (element: Element) => {
    const start = element.scrollTop;

    if (start <= 0) {
        return;
    }

    if (prefersReducedMotion()) {
        element.scrollTop = 0;
        return;
    }

    const startedAt = performance.now();
    const step = () => {
        const progress = Math.min((performance.now() - startedAt) / SCROLL_DURATION_MS, 1);
        // Parte veloce e rallenta in arrivo (ease-out cubica).
        element.scrollTop = start * (1 - (1 - (1 - progress) ** 3));

        if (progress < 1) {
            requestAnimationFrame(step);
        }
    };

    requestAnimationFrame(step);
};

/** Come `scrollListToTop`, ma la lista risale con un'animazione: vedere le righe scorrere fa capire dove si è finiti. */
const scrollListToTopSmoothly = (list: Element) => {
    [list, ...list.querySelectorAll<HTMLElement>('[data-slot="table-container"]')].forEach(animateScrollToTop);

    const outer = getListScrollContainers(list.parentElement).at(-1);

    if (outer && list.getBoundingClientRect().top < outer.getBoundingClientRect().top) {
        list.scrollIntoView({ block: "start", behavior: prefersReducedMotion() ? "auto" : "smooth" });
    }
};

type ScrollToTopButtonProps = {
    /** La lista da riportare in cima: la si chiede al clic e a ogni scorrimento, perché cambia con la pagina. */
    getList: () => Element | null | undefined;
};

/**
 * Card 96: con «Tutte» le righe per pagina la tabella può essere lunga migliaia di righe, e per
 * tornare ai filtri bisognava scorrere tutto all'indietro. Un pulsante fluttuante in basso a
 * destra, che compare solo dopo essere scesi di un po': lì resta a portata di mano anche in fondo
 * alla lista, dove la barra dei filtri non si vede più.
 *
 * Ascolta lo scorrimento di tutta la pagina in fase di cattura (l'evento `scroll` non risale): la
 * lista scorre dentro il suo contenitore su desktop e dentro il riquadro della pagina sul
 * telefono, vedi `getListScrollContainers`.
 */
const ScrollToTopButton = ({ getList }: ScrollToTopButtonProps) => {
    const [isVisible, setIsVisible] = useState(false);

    useEffect(() => {
        const update = () => {
            const list = getList();

            if (!list) {
                setIsVisible(false);
                return;
            }

            const containers = [
                ...list.querySelectorAll<HTMLElement>('[data-slot="table-container"]'),
                ...getListScrollContainers(list),
            ];
            setIsVisible(containers.some((container) => container.scrollTop > SHOW_AFTER_PX));
        };

        update();
        document.addEventListener("scroll", update, { capture: true, passive: true });

        return () => document.removeEventListener("scroll", update, { capture: true });
    }, [getList]);

    if (!isVisible) {
        return null;
    }

    return createPortal(
        <Button
            type="button"
            size="icon"
            className="fixed right-6 bottom-12 z-40 size-10 rounded-(--radius-pill) shadow-lg max-sm:right-4 max-sm:bottom-[calc(6.25rem+env(safe-area-inset-bottom))] max-sm:z-20"
            aria-label="Torna in cima alla lista"
            title="Torna in cima alla lista"
            onClick={() => {
                const list = getList();

                if (list) {
                    scrollListToTopSmoothly(list);
                }
            }}
        >
            <ArrowUp className="size-5" aria-hidden />
        </Button>,
        document.body
    );
};

export default ScrollToTopButton;
