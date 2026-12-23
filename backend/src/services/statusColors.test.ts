import { beforeEach, describe, expect, it, vi } from "vitest";

const mkdir = vi.fn();
const readFile = vi.fn();
const writeFile = vi.fn();

// La scrittura atomica ha i suoi test: qui conta solo cosa si scrive e dove.
vi.mock("./atomicFile", () => ({
    writeFileAtomically: (filePath: string, content: unknown) => writeFile(filePath, content, "utf-8") as Promise<void>,
}));

vi.mock("node:fs", () => {
    const promises = {
        mkdir: (...args: unknown[]) => mkdir(...args),
        readFile: (...args: unknown[]) => readFile(...args),
        writeFile: (...args: unknown[]) => writeFile(...args),
    };
    return { default: { promises }, promises };
});

import { invalidateJsonSettingsCaches } from "./jsonSettingsStore";
import { StatusColorsError, defaultStatusColors, getStatusColors, setStatusColors } from "./statusColors";

const missingFile = () => Object.assign(new Error("ENOENT"), { code: "ENOENT" });

beforeEach(() => {
    vi.clearAllMocks();
    invalidateJsonSettingsCaches();
    mkdir.mockResolvedValue(undefined);
    writeFile.mockResolvedValue(undefined);
    readFile.mockRejectedValue(missingFile());
});

describe("colori di stato", () => {
    it("senza file valgono i colori di oggi e il default non viene scritto", async () => {
        expect(await getStatusColors()).toEqual(defaultStatusColors);
        expect(defaultStatusColors["intervention.paidNoInvoice"]).toBe("blue");
        expect(writeFile).not.toHaveBeenCalled();
    });

    it("un file modificato a mano: chiavi e colori sconosciuti tornano al predefinito, il resto resta", async () => {
        readFile.mockResolvedValueOnce(
            JSON.stringify({
                "intervention.unpaid": "violet",
                "intervention.invoiced": "fucsia",
                "report.open": "violet",
                "altro.significato": "red",
            })
        );

        const colors = await getStatusColors();

        expect(colors["intervention.unpaid"]).toBe("violet");
        expect(colors["intervention.invoiced"]).toBe("green");
        expect(colors).not.toHaveProperty("altro.significato");
        // I report usano le chiavi degli interventi (0064): le vecchie `report.*` di un file salvato prima non contano più.
        expect(colors).not.toHaveProperty("report.open");
        expect(colors).not.toHaveProperty("report.closed");
    });

    it("salva su status-colors-settings.json unendo la scelta al resto", async () => {
        const saved = await setStatusColors({ "contract.draft": "grey" });

        expect(saved["contract.draft"]).toBe("grey");
        expect(saved["contract.active"]).toBe("green");
        expect(String(writeFile.mock.calls[0][0])).toContain("status-colors-settings.json");
        expect(await getStatusColors()).toEqual(saved);
    });

    it.each([{ "intervention.unpaid": "fucsia" }, { "report.open": "red" }, { "intervention.unpaid": 3 }])(
        "rifiuta %j senza scrivere",
        async (input) => {
            await expect(setStatusColors(input)).rejects.toBeInstanceOf(StatusColorsError);
            expect(writeFile).not.toHaveBeenCalled();
        }
    );
});
