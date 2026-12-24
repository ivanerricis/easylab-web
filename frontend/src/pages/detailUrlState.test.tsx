import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route, Routes, useNavigate } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
    getCustomer: vi.fn(),
    getTechnician: vi.fn(),
    listInterventions: vi.fn(),
    listContracts: vi.fn(),
    listCustomerDevices: vi.fn(),
    listDevices: vi.fn(),
    listIssues: vi.fn(),
    listCollaborators: vi.fn(),
    listCustomers: vi.fn(),
    listContractPackages: vi.fn(),
}));

vi.mock("@/lib/api", async () => ({
    ...(await vi.importActual<typeof import("@/lib/api/errors")>("@/lib/api/errors")),
    ...Object.fromEntries(
        Object.keys(api).map((name) => [
            name,
            (...args: unknown[]) => (api[name as keyof typeof api] as (...a: unknown[]) => unknown)(...args),
        ])
    ),
}));

vi.mock("@/lib/api/customerFiles", async () => ({
    ...(await vi.importActual<typeof import("@/lib/api/customerFiles")>("@/lib/api/customerFiles")),
    getCustomerFileCount: vi.fn().mockResolvedValue(0),
    listCustomerFiles: vi.fn().mockResolvedValue({ path: [], folders: [], files: [] }),
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import CustomerPage from "./customers/CustomerPage";
import TechnicianPage from "./technicians/TechnicianPage";
import { currentLocation } from "@/test/currentLocation";
import { LocationProbe } from "@/test/locationProbe";
import { renderWithProviders } from "@/test/render";

/** Cinque pagine per ogni lista, così la pagina dell'indirizzo è valida. */
const fivePages = () => Promise.resolve({ items: [], totalItems: 100, page: 1, pageSize: 10, totalPages: 5 });

const OtherCustomer = () => {
    const navigate = useNavigate();

    return <button onClick={() => navigate("/clients/4")}>Altro cliente</button>;
};

/** Le rotte di `App.tsx`, con la navigazione vera. */
const renderAt = (route: string) =>
    renderWithProviders(
        <>
            <Routes>
                <Route path="/clients/:id/:tab?" element={<CustomerPage />} />
                <Route path="/technicians/:id" element={<TechnicianPage />} />
            </Routes>
            <OtherCustomer />
            <LocationProbe />
        </>,
        { route }
    );

const lastCall = (mock: ReturnType<typeof vi.fn>) => mock.mock.lastCall?.[0] as Record<string, unknown>;

const customerRoute =
    "/clients/3?status=paid&page=2&contractStatus=expired&contractPage=3&deviceType=firewall&deviceQ=nas&devicePage=4";

const expectRestoredCustomer = async () => {
    await screen.findByRole("heading", { level: 1, name: "Mario Rossi" });
    await waitFor(() => {
        expect(lastCall(api.listInterventions)).toMatchObject({ customerId: 3, status: "paid", page: 2 });
        expect(lastCall(api.listContracts)).toMatchObject({ status: "expired", page: 3 });
        expect(lastCall(api.listCustomerDevices)).toMatchObject({ type: "firewall", search: "nas", page: 4 });
    });
};

beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    api.listDevices.mockResolvedValue([]);
    api.listIssues.mockResolvedValue([]);
    api.listCollaborators.mockResolvedValue([]);
    api.listContractPackages.mockResolvedValue([]);
    api.listInterventions.mockImplementation(fivePages);
    api.listContracts.mockImplementation(fivePages);
    api.listCustomerDevices.mockImplementation(fivePages);
    api.getCustomer.mockImplementation((id: number) =>
        Promise.resolve({
            id,
            firstName: "Mario",
            lastName: "Rossi",
            phoneNumber: "333",
            createdAt: "2026-01-01T00:00:00.000Z",
        })
    );
    api.getTechnician.mockResolvedValue({
        id: 50,
        firstName: "Paolo",
        lastName: "Neri",
        phoneNumber: "333",
        createdAt: "2026-01-01T00:00:00.000Z",
    });
});

describe("stato delle liste nell'indirizzo: scheda cliente", () => {
    it("rimontata con lo stesso indirizzo riprende filtri e pagine di ogni lista", async () => {
        const first = renderAt(customerRoute);
        await expectRestoredCustomer();
        const written = screen.getByTestId("location").textContent ?? "";
        expect(written).toBe(customerRoute);
        first.unmount();
        vi.clearAllMocks();
        api.listInterventions.mockImplementation(fivePages);

        renderAt(written);

        await expectRestoredCustomer();
    });

    it("cambiando tab l'indirizzo conserva i parametri", async () => {
        renderAt(customerRoute);
        await expectRestoredCustomer();

        await userEvent.click(screen.getByRole("tab", { name: /^Dispositivi/ }));

        expect(screen.getByTestId("location")).toHaveTextContent(
            customerRoute.replace("/clients/3", "/clients/3/devices")
        );
        expect(screen.getByRole("searchbox", { name: "Cerca tra i dispositivi del cliente" })).toHaveValue("nas");
    });

    it("cambiare le righe per pagina riporta alla prima solo quella lista", async () => {
        renderAt(customerRoute);
        await expectRestoredCustomer();

        await userEvent.click(screen.getByRole("combobox", { name: "Righe per pagina" }));
        await userEvent.click(await screen.findByRole("option", { name: "20" }));

        await waitFor(() => expect(lastCall(api.listInterventions)).toMatchObject({ page: 1, pageSize: 20 }));
        expect(currentLocation().params).not.toHaveProperty("page");
        expect(currentLocation().params).toMatchObject({ status: "paid", contractPage: "3", devicePage: "4" });
    });

    /** Le tre liste correggono la pagina quasi insieme: nessuna deve rimettere quella di un'altra. */
    it("le pagine che non esistono più si correggono tutte", async () => {
        const onePage = () => Promise.resolve({ items: [], totalItems: 1, page: 1, pageSize: 10, totalPages: 1 });
        api.listInterventions.mockImplementation(onePage);
        api.listContracts.mockImplementation(onePage);
        api.listCustomerDevices.mockImplementation(onePage);

        renderAt("/clients/3?page=3&contractPage=3&devicePage=3");

        await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/clients/3"), { timeout: 8000 });
    });

    it("passando a un altro cliente filtri e pagine non lo seguono", async () => {
        renderAt(customerRoute);
        await expectRestoredCustomer();

        await userEvent.click(screen.getByRole("button", { name: "Altro cliente" }));

        await waitFor(() => {
            expect(lastCall(api.listInterventions)).toMatchObject({ customerId: 4, status: "all", page: 1 });
            expect(lastCall(api.listContracts)).toMatchObject({ customerId: 4, status: "all", page: 1 });
            expect(lastCall(api.listCustomerDevices)).toMatchObject({ customerId: 4, type: "all", page: 1 });
        });
        expect(screen.getByTestId("location").textContent).toBe("/clients/4");
    });
});

describe("stato della lista nell'indirizzo: scheda tecnico", () => {
    it("parte dagli aperti, scrive «all» e lo riprende da rimontata", async () => {
        const first = renderAt("/technicians/50?page=2");
        await screen.findByRole("heading", { level: 1 });
        await waitFor(() => expect(lastCall(api.listInterventions)).toMatchObject({ status: "open", page: 2 }));

        await userEvent.click(screen.getByRole("combobox", { name: "Filtra gli interventi per stato" }));
        await userEvent.click(await screen.findByRole("option", { name: "Tutti gli interventi" }));

        await waitFor(() => expect(lastCall(api.listInterventions)).toMatchObject({ status: "all", page: 1 }));
        expect(screen.getByTestId("location").textContent).toBe("/technicians/50?status=all");
        first.unmount();
        api.listInterventions.mockClear();

        renderAt("/technicians/50?status=all");

        await waitFor(() => expect(lastCall(api.listInterventions)).toMatchObject({ status: "all" }));
    });
});
