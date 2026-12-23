import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    listCustomerFiles: vi.fn(),
    getCustomerFileCount: vi.fn(),
    deleteCustomerFile: vi.fn(),
    deleteCustomerFolder: vi.fn(),
    findUploadConflicts: vi.fn(),
    uploadCustomerFiles: vi.fn(),
    updateCustomerFile: vi.fn(),
    updateCustomerFolder: vi.fn(),
}));

const fileDrop = vi.hoisted(() => ({ collectDroppedFiles: vi.fn() }));
vi.mock("@/lib/fileDrop", async () => {
    const actual = await vi.importActual<typeof import("@/lib/fileDrop")>("@/lib/fileDrop");
    return { ...actual, ...fileDrop };
});

vi.mock("@/lib/api/customerFiles", async () => {
    const actual = await vi.importActual<typeof import("@/lib/api/customerFiles")>("@/lib/api/customerFiles");
    return { ...actual, ...api };
});

const toastError = vi.fn();
vi.mock("sonner", () => ({
    toast: { error: (...args: unknown[]) => toastError(...args), success: vi.fn(), info: vi.fn() },
}));

import { CustomerFilesSection } from "./customer-files-section";
import { useCustomerFiles } from "../hooks/useCustomerFiles";
import { renderWithProviders } from "@/test/render";
import { resetCustomerFileUploadsForTests } from "../hooks/customerFileUploads";

const Harness = () => {
    const files = useCustomerFiles(3, true);
    return <CustomerFilesSection customerId={3} customerName="Mario Rossi" files={files} />;
};

const file = {
    id: 9,
    folderId: 5,
    fileName: "offerta.pdf",
    sizeBytes: 2048,
    contentType: "application/pdf",
    uploadedAt: "2026-12-22T08:00:00.000Z",
    uploadedByName: "Ivan",
    nasCopiedAt: null,
    missing: false,
};

describe("CustomerFilesSection", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        resetCustomerFileUploadsForTests();
        api.getCustomerFileCount.mockResolvedValue(1);
        api.listCustomerFiles.mockResolvedValue({
            path: [
                { id: 4, name: "Progetti" },
                { id: 5, name: "2026" },
            ],
            folders: [{ id: 6, name: "Foto", createdAt: "2026-12-22T08:00:00.000Z", itemCount: 0 }],
            files: [file],
        });
    });

    it("apre la cartella dell'indirizzo e mostra le briciole di pane", async () => {
        renderWithProviders(<Harness />, { route: "/clients/3/files?cartella=5" });

        // Tabella e card del telefono sono tutte e due nel DOM di prova.
        expect((await screen.findAllByText("offerta.pdf"))[0]).toBeInTheDocument();
        expect(api.listCustomerFiles).toHaveBeenCalledWith(3, 5);
        const crumbs = screen.getByRole("navigation", { name: "Percorso della cartella" });
        expect(within(crumbs).getByRole("button", { name: "Progetti" })).toBeEnabled();
        // L'ultima è la cartella aperta: non si clicca.
        expect(within(crumbs).getByRole("button", { name: "2026" })).toBeDisabled();
        expect(screen.getAllByText("Vuota").length).toBeGreaterThan(0);
    });

    it("se la cartella nuova non si carica mostra l'errore, non i file di quella di prima", async () => {
        renderWithProviders(<Harness />, { route: "/clients/3/files?cartella=5" });
        await screen.findAllByText("offerta.pdf");
        api.listCustomerFiles.mockRejectedValue(new Error("Server non raggiungibile"));

        await userEvent.click(screen.getByRole("button", { name: "Progetti" }));

        expect((await screen.findAllByText("Server non raggiungibile.")).length).toBeGreaterThan(0);
        expect(screen.queryByText("offerta.pdf")).not.toBeInTheDocument();
        expect(screen.getAllByRole("button", { name: "Riprova" }).length).toBeGreaterThan(0);
    });

    it("elimina un file solo dopo la conferma con ELIMINA", async () => {
        api.deleteCustomerFile.mockResolvedValue({ message: "ok" });
        renderWithProviders(<Harness />, { route: "/clients/3/files?cartella=5" });
        const [name] = await screen.findAllByText("offerta.pdf");

        await userEvent.pointer({ keys: "[MouseRight]", target: name });
        await userEvent.click(await screen.findByRole("menuitem", { name: /Elimina/ }));

        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText(/Eliminare «offerta.pdf» di Mario Rossi/)).toBeInTheDocument();
        expect(api.deleteCustomerFile).not.toHaveBeenCalled();

        await userEvent.type(within(dialog).getByLabelText("Digita ELIMINA per confermare"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() => expect(api.deleteCustomerFile).toHaveBeenCalledWith(3, 9));
    });

    it("scarta subito un file oltre 99 MB e carica gli altri", async () => {
        api.findUploadConflicts.mockResolvedValue([]);
        api.uploadCustomerFiles.mockResolvedValue([]);
        const { container } = renderWithProviders(<Harness />, { route: "/clients/3/files" });
        await screen.findAllByText("offerta.pdf");

        const big = new File(["x"], "video.mp4");
        Object.defineProperty(big, "size", { value: 120 * 1024 * 1024 });
        const small = new File(["ciao"], "note.txt");
        const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;

        await userEvent.upload(input, [big, small]);

        await waitFor(() => expect(api.uploadCustomerFiles).toHaveBeenCalledTimes(1));
        expect(toastError).toHaveBeenCalledWith(expect.stringContaining("video.mp4"));
        expect(api.findUploadConflicts).toHaveBeenCalledWith(3, null, ["note.txt"]);
        expect(api.uploadCustomerFiles.mock.calls[0][1].items.map((item: { path: string }) => item.path)).toEqual([
            "note.txt",
        ]);
    });

    it("cambiando pagina il caricamento continua, la barra riappare al ritorno e la scheda chiede conferma prima di chiudersi", async () => {
        api.findUploadConflicts.mockResolvedValue([]);
        let finish: (value: unknown[]) => void = () => {};
        api.uploadCustomerFiles.mockImplementation(
            (_customerId: number, params: { onProgress: (loaded: number) => void }) => {
                params.onProgress(2);
                return new Promise((resolve) => {
                    finish = resolve;
                });
            }
        );
        const first = renderWithProviders(<Harness />, { route: "/clients/3/files" });
        await screen.findAllByText("offerta.pdf");

        const input = first.container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;
        await userEvent.upload(input, [new File(["ciao"], "note.txt")]);
        expect(await screen.findByText(/Caricamento 0\/1/)).toBeInTheDocument();

        const leave = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(leave);
        expect(leave.defaultPrevented).toBe(true);

        // Un'altra pagina: il tab File si smonta, il caricamento no.
        first.unmount();
        renderWithProviders(<Harness />, { route: "/clients/3/files" });
        expect(await screen.findByText(/Caricamento 0\/1/)).toBeInTheDocument();

        const listCalls = api.listCustomerFiles.mock.calls.length;
        finish([]);
        await waitFor(() => expect(screen.queryByText(/Caricamento 0\/1/)).not.toBeInTheDocument());
        // Il tab File aperto adesso ricarica l'elenco.
        await waitFor(() => expect(api.listCustomerFiles.mock.calls.length).toBeGreaterThan(listCalls));

        const after = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(after);
        expect(after.defaultPrevented).toBe(false);
        expect(api.uploadCustomerFiles).toHaveBeenCalledTimes(1);
    });

    /** Un DataTransfer finto: jsdom non ne ha uno. Come nei browser, `types` elenca i tipi scritti. */
    const fakeDataTransfer = (initial: Record<string, string> = {}, files = false) => {
        const data = new Map(Object.entries(initial));
        return {
            get types() {
                return [...(files ? ["Files"] : []), ...data.keys()];
            },
            setData: (type: string, value: string) => void data.set(type, value),
            getData: (type: string) => data.get(type) ?? "",
            dropEffect: "none",
            effectAllowed: "all",
        };
    };

    const tableRow = async (name: string) =>
        (await screen.findAllByText(name)).map((element) => element.closest("tr")).find(Boolean)!;

    it("Ctrl+clic seleziona più righe; la barra elimina tutto con una conferma e scarica lo ZIP", async () => {
        api.deleteCustomerFile.mockResolvedValue({ message: "ok" });
        api.deleteCustomerFolder.mockResolvedValue({ message: "ok" });
        const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
        renderWithProviders(<Harness />, { route: "/clients/3/files?cartella=5" });

        fireEvent.click(await tableRow("offerta.pdf"), { ctrlKey: true });
        fireEvent.click(await tableRow("Foto"), { ctrlKey: true });

        const toolbar = await screen.findByRole("toolbar", { name: "Azioni sugli elementi selezionati" });
        expect(within(toolbar).getByText("2 selezionati")).toBeInTheDocument();

        await userEvent.click(within(toolbar).getByRole("button", { name: "Scarica ZIP" }));
        const link = click.mock.contexts[0] as HTMLAnchorElement;
        expect(link.href).toContain("/customers/3/files/zip?files=9&folders=6");
        click.mockRestore();

        await userEvent.click(within(toolbar).getByRole("button", { name: "Elimina" }));
        const dialog = await screen.findByRole("dialog");
        expect(within(dialog).getByText(/Eliminare 2 elementi di Mario Rossi/)).toBeInTheDocument();
        await userEvent.type(within(dialog).getByLabelText("Digita ELIMINA per confermare"), "ELIMINA");
        await userEvent.click(within(dialog).getByRole("button", { name: "Elimina" }));

        await waitFor(() => expect(api.deleteCustomerFolder).toHaveBeenCalledWith(3, 6));
        expect(api.deleteCustomerFile).toHaveBeenCalledWith(3, 9);
    });

    it("Maiusc+clic seleziona le righe fra l'ultima scelta e quella cliccata", async () => {
        api.listCustomerFiles.mockResolvedValue({
            path: [],
            folders: [{ id: 6, name: "Foto", createdAt: "2026-12-22T08:00:00.000Z", itemCount: 0 }],
            files: [file, { ...file, id: 10, fileName: "preventivo.pdf" }],
        });
        renderWithProviders(<Harness />, { route: "/clients/3/files" });

        fireEvent.click(await tableRow("Foto"), { ctrlKey: true });
        fireEvent.click(await tableRow("preventivo.pdf"), { shiftKey: true });

        const toolbar = await screen.findByRole("toolbar", { name: "Azioni sugli elementi selezionati" });
        expect(within(toolbar).getByText("3 selezionati")).toBeInTheDocument();
    });

    it("trascinare un file su una cartella lo sposta lì", async () => {
        api.updateCustomerFile.mockResolvedValue({});
        renderWithProviders(<Harness />, { route: "/clients/3/files?cartella=5" });
        const fileRow = await tableRow("offerta.pdf");
        const folderRow = await tableRow("Foto");
        const dataTransfer = fakeDataTransfer();

        fireEvent.dragStart(fileRow, { dataTransfer });
        fireEvent.dragOver(folderRow, { dataTransfer });
        expect(folderRow).toHaveAttribute("data-drop-over");
        fireEvent.drop(folderRow, { dataTransfer });

        await waitFor(() => expect(api.updateCustomerFile).toHaveBeenCalledWith(3, 9, { folderId: 6 }));
        expect(folderRow).not.toHaveAttribute("data-drop-over");
    });

    it("una cartella trascinata non si offre come destinazione di se stessa", async () => {
        renderWithProviders(<Harness />, { route: "/clients/3/files?cartella=5" });
        const folderRow = await tableRow("Foto");
        const dataTransfer = fakeDataTransfer();

        fireEvent.dragStart(folderRow, { dataTransfer });
        const over = fireEvent.dragOver(folderRow, { dataTransfer });

        // `fireEvent` restituisce false se il gestore ha chiamato preventDefault (= rilascio permesso).
        expect(over).toBe(true);
        expect(folderRow).not.toHaveAttribute("data-drop-over");
    });

    it("file trascinati dal PC su una cartella si caricano dentro quella cartella", async () => {
        api.findUploadConflicts.mockResolvedValue([]);
        api.uploadCustomerFiles.mockResolvedValue([]);
        fileDrop.collectDroppedFiles.mockResolvedValue([{ file: new File(["x"], "a.txt"), path: "a.txt" }]);
        renderWithProviders(<Harness />, { route: "/clients/3/files?cartella=5" });
        const folderRow = await tableRow("Foto");
        const dataTransfer = fakeDataTransfer({}, true);

        fireEvent.dragOver(folderRow, { dataTransfer });
        fireEvent.drop(folderRow, { dataTransfer });

        await waitFor(() => expect(api.findUploadConflicts).toHaveBeenCalledWith(3, 6, ["a.txt"]));
        await waitFor(() => expect(api.uploadCustomerFiles.mock.calls[0][1].folderId).toBe(6));
    });

    it("con un nome già presente chiede cosa fare, e «Salta» non carica quel file", async () => {
        api.findUploadConflicts.mockResolvedValue([0]);
        api.uploadCustomerFiles.mockResolvedValue([]);
        const { container } = renderWithProviders(<Harness />, { route: "/clients/3/files" });
        await screen.findAllByText("offerta.pdf");
        const input = container.querySelector<HTMLInputElement>('input[type="file"][multiple]')!;

        await userEvent.upload(input, [new File(["a"], "offerta.pdf"), new File(["b"], "altro.pdf")]);
        const dialog = await screen.findByRole("dialog");
        await userEvent.click(within(dialog).getByRole("button", { name: "Salta questi" }));

        await waitFor(() => expect(api.uploadCustomerFiles).toHaveBeenCalledTimes(1));
        const params = api.uploadCustomerFiles.mock.calls[0][1];
        expect(params.items.map((item: { path: string }) => item.path)).toEqual(["altro.pdf"]);
        expect(params.conflict).toBeUndefined();
    });
});
