import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    getCustomerFilesNasStatus: vi.fn(),
    syncCustomerFilesToNas: vi.fn(),
    recoverCustomerFilesFromNas: vi.fn(),
}));

vi.mock("@/lib/api", async () => {
    const errors = await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors");
    return { ...errors, ...api };
});

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import BackupCustomerFilesCard from "@/components/settings/backup/backupCustomerFilesCard";
import { renderWithProviders } from "@/test/render";

const status = {
    nasEnabled: true,
    active: 5,
    copied: 3,
    pending: 2,
    activeBytes: 5_000_000,
    pendingBytes: 2_000_000,
    missingOnDisk: 0,
    activity: null,
    lastSync: null,
    lastRecover: null,
    purgeAfterDays: 30,
};

beforeEach(() => {
    vi.clearAllMocks();
});

describe("BackupCustomerFilesCard", () => {
    it("con il NAS spento avvisa che i file stanno solo sul server e spegne i pulsanti", async () => {
        api.getCustomerFilesNasStatus.mockResolvedValue({ ...status, nasEnabled: false, copied: 0, pending: 5 });
        renderWithProviders(<BackupCustomerFilesCard />);

        expect(await screen.findByText("La copia sul NAS è spenta")).toBeInTheDocument();
        expect(screen.getByText(/sono solo sul disco del server/)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Copia ora" })).toBeDisabled();
        expect(screen.getByRole("button", { name: "Recupera dal NAS" })).toBeDisabled();
    });

    it("«Copia ora» avvia la copia e mostra l'avanzamento", async () => {
        api.getCustomerFilesNasStatus.mockResolvedValue(status);
        api.syncCustomerFilesToNas.mockResolvedValue({
            ...status,
            activity: { kind: "sync", startedAt: "2026-12-22T10:00:00Z", done: 1, total: 2 },
        });
        renderWithProviders(<BackupCustomerFilesCard />);

        await userEvent.click(await screen.findByRole("button", { name: "Copia ora" }));

        expect(api.syncCustomerFilesToNas).toHaveBeenCalledTimes(1);
        expect(await screen.findByText(/Copia sul NAS in corso: 1 di 2/)).toBeInTheDocument();
    });

    it("con file mancanti sul disco propone il recupero", async () => {
        api.getCustomerFilesNasStatus.mockResolvedValue({ ...status, missingOnDisk: 2 });
        api.recoverCustomerFilesFromNas.mockResolvedValue(status);
        renderWithProviders(<BackupCustomerFilesCard />);

        expect(await screen.findByText("2 file mancano sul disco del server")).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Recupera dal NAS" }));
        expect(api.recoverCustomerFilesFromNas).toHaveBeenCalledTimes(1);
    });
});
