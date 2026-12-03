import { afterEach, describe, expect, it, vi } from "vitest";
import { logoFileToDataUrl } from "./logoImage";

/**
 * Un `Image` finto che registra l'indirizzo ricevuto e risponde come il browser: carica i data URL
 * e rifiuta gli indirizzi `blob:`, come fa la Content-Security-Policy dell'app in produzione.
 */
class CspLikeImage {
    static lastSrc = "";
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    naturalWidth = 512;
    naturalHeight = 256;

    set src(value: string) {
        CspLikeImage.lastSrc = value;
        queueMicrotask(() => (value.startsWith("data:") ? this.onload?.() : this.onerror?.()));
    }
}

describe("logoFileToDataUrl", () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it("legge il file come data URL e non come indirizzo blob:, che la policy dell'app blocca", async () => {
        vi.stubGlobal("Image", CspLikeImage);
        const createObjectURL = vi.fn(() => "blob:non-ammesso");
        vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
        // Senza un vero canvas (jsdom) la riduzione si ferma dopo il caricamento dell'immagine:
        // basta a dire che l'immagine è stata letta, che è quello che falliva in produzione.
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);

        const file = new File([new Uint8Array([137, 80, 78, 71])], "logo.png", { type: "image/png" });

        await expect(logoFileToDataUrl(file)).rejects.toThrow("Impossibile elaborare l'immagine");
        expect(CspLikeImage.lastSrc).toMatch(/^data:image\/png;base64,/);
        expect(createObjectURL).not.toHaveBeenCalled();
    });

    it("rifiuta un file che non è PNG né JPEG", async () => {
        const file = new File(["<svg/>"], "logo.svg", { type: "image/svg+xml" });

        await expect(logoFileToDataUrl(file)).rejects.toThrow("Il logo deve essere un'immagine PNG o JPEG");
    });
});
