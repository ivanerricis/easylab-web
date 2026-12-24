import { act, renderHook, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const listInterventions = vi.fn();

vi.mock("@/lib/api", async () => ({
    ...(await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors")),
    listInterventions: (...args: unknown[]) => listInterventions(...args),
}));

import { useInterventionsOf } from "./useInterventionsOf";

const emptyPage = { items: [], totalItems: 0, page: 1, pageSize: 10, totalPages: 1 };

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    listInterventions.mockResolvedValue(emptyPage);
});

describe("useInterventionsOf", () => {
    /** L'errore arriva alla tabella del tab tramite `interventions.error`. */
    it("espone l'errore della lista", async () => {
        listInterventions.mockRejectedValue(new Error("rete"));

        const { result } = renderHook(
            () =>
                useInterventionsOf({
                    owner: { customerId: 1 },
                    tableKeyPrefix: "customer",
                    ownerLabel: "del cliente",
                }),
            { wrapper: MemoryRouter }
        );

        await waitFor(() => {
            expect(result.current.interventions.error).toBe("Impossibile caricare gli interventi del cliente");
        });
    });

    it("riporta la pagina degli interventi all'ultima valida quando la richiesta la supera", async () => {
        listInterventions.mockResolvedValue({ items: [], totalItems: 4, page: 5, pageSize: 10, totalPages: 1 });

        const { result } = renderHook(
            () =>
                useInterventionsOf({
                    owner: { collaboratorId: 1 },
                    tableKeyPrefix: "collaborator",
                    ownerLabel: "del collaboratore",
                }),
            { wrapper: MemoryRouter }
        );

        act(() => {
            result.current.interventions.setPage(5);
        });

        await waitFor(() => {
            expect(result.current.interventions.page).toBe(1);
        });
    });
});
