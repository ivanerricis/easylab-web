import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContractDto } from "@/types/dtos";
import SignedContractSection from "./signed-contract-section";

const uploadSignedContract = vi.hoisted(() => vi.fn());

vi.mock("@/lib/api", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/api")>()),
    uploadSignedContract,
}));

const makeContract = (signed: boolean) =>
    ({
        id: 7,
        signedContract: signed
            ? { fileName: "firmato.pdf", sizeBytes: 1000, uploadedAt: "2026-12-01T10:00:00.000Z" }
            : null,
    }) as unknown as ContractDto;

const pdf = () => new File(["%PDF"], "nuovo.pdf", { type: "application/pdf" });

describe("SignedContractSection", () => {
    beforeEach(() => {
        uploadSignedContract.mockReset();
        uploadSignedContract.mockResolvedValue(undefined);
    });

    it("sostituendo chiede conferma e carica solo dopo il consenso", async () => {
        const onChanged = vi.fn().mockResolvedValue(undefined);
        render(<SignedContractSection contract={makeContract(true)} onChanged={onChanged} />);

        await userEvent.upload(screen.getByLabelText("File del contratto firmato"), pdf());

        expect(await screen.findByText("Sostituire il contratto firmato?")).toBeInTheDocument();
        expect(screen.getByText(/Il PDF attuale \(firmato\.pdf/)).toBeInTheDocument();
        expect(uploadSignedContract).not.toHaveBeenCalled();

        await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sostituisci" }));

        await waitFor(() => expect(uploadSignedContract).toHaveBeenCalledTimes(1));
        expect(onChanged).toHaveBeenCalled();
    });

    it("annullando la conferma non carica nulla", async () => {
        render(<SignedContractSection contract={makeContract(true)} onChanged={vi.fn()} />);

        await userEvent.upload(screen.getByLabelText("File del contratto firmato"), pdf());
        await userEvent.click(await screen.findByRole("button", { name: "Annulla" }));

        expect(uploadSignedContract).not.toHaveBeenCalled();
    });

    it("il primo caricamento è immediato, senza conferma", async () => {
        const onChanged = vi.fn().mockResolvedValue(undefined);
        render(<SignedContractSection contract={makeContract(false)} onChanged={onChanged} />);

        await userEvent.upload(screen.getByLabelText("File del contratto firmato"), pdf());

        await waitFor(() => expect(uploadSignedContract).toHaveBeenCalledTimes(1));
        expect(screen.queryByText("Sostituire il contratto firmato?")).not.toBeInTheDocument();
    });

    it("indica formato e dimensione massima accettati", () => {
        render(<SignedContractSection contract={makeContract(false)} onChanged={vi.fn()} />);

        expect(screen.getByText(/Solo PDF, massimo/)).toBeInTheDocument();
    });
});
