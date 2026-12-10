import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { pickDate } from "@/test/pickDate";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    getCustomersExportUrl: vi.fn((params?: object) => `clienti:${JSON.stringify(params ?? null)}`),
    getInterventionsExportUrl: vi.fn((params?: object) => `interventi:${JSON.stringify(params ?? null)}`),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return { ...errors, ...api };
});

import ExportSettingsSection from "./exportSettingsSection";
import { renderWithProviders } from "@/test/render";

/**
 * Il download parte assegnando `window.location.href`: il file lo serve il browser, quindi il
 * test si limita a fissare l'indirizzo richiesto (i filtri scelti nella card ci finiscono
 * dentro) invece di simulare uno scaricamento.
 */
const stubLocation = () => {
    const location = { ...window.location, href: "" };
    Object.defineProperty(window, "location", { value: location, configurable: true });
    return location;
};

/**
 * Le due righe hanno gli stessi campi ("Stato", "Data di inizio"...): ogni ricerca parte dalla
 * riga del proprio pulsante, altrimenti trova quella sbagliata o ne trova due.
 */
const cardOf = (exportButtonName: string) =>
    within(screen.getByRole("button", { name: exportButtonName }).closest("[data-export-row]") as HTMLElement);

describe("ExportSettingsSection", () => {
    beforeEach(() => {
        api.getCustomersExportUrl.mockClear();
        api.getInterventionsExportUrl.mockClear();
    });

    it("esporta l'anagrafica clienti senza filtri", async () => {
        const location = stubLocation();
        renderWithProviders(<ExportSettingsSection />);

        await userEvent.click(screen.getByRole("button", { name: "Esporta clienti" }));

        expect(api.getCustomersExportUrl).toHaveBeenCalledWith();
        expect(location.href).toBe("clienti:null");
    });

    it("esporta tutto l'archivio quando non si tocca niente", async () => {
        const location = stubLocation();
        renderWithProviders(<ExportSettingsSection />);

        await userEvent.click(screen.getByRole("button", { name: "Esporta interventi" }));
        expect(location.href).toBe('interventi:{"status":"all","type":"all"}');
    });

    /** Il filtro della vecchia pagina Report non si è perso: i lavori in laboratorio sono il Tipo «Laboratorio». */
    it("passa stato, tipo e periodo scelti nella card degli interventi", async () => {
        const location = stubLocation();
        renderWithProviders(<ExportSettingsSection />);
        const card = cardOf("Esporta interventi");

        await userEvent.click(card.getByRole("combobox", { name: /Stato/ }));
        await userEvent.click(screen.getByRole("option", { name: "Pagato" }));
        await userEvent.click(card.getByRole("combobox", { name: /Tipo/ }));
        await userEvent.click(screen.getByRole("option", { name: "Intervento in sede" }));
        await pickDate(userEvent.setup(), card.getByRole("button", { name: "Data di inizio" }), "2026-02-01");
        await userEvent.click(screen.getByRole("button", { name: "Esporta interventi" }));

        expect(location.href).toBe('interventi:{"status":"paid","type":"customer_site","dateFrom":"2026-02-01"}');
        // Menu di Radix e un calendario in un mese passato: lenti con la suite in parallelo.
    }, 15_000);
});
