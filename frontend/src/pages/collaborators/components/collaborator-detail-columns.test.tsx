import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderWithProviders } from "@/test/render";
import type { InterventionDto } from "@/types/dtos";
import { collaboratorInterventionColumns } from "./collaborator-detail-columns";

/**
 * Le celle della tabella degli interventi della scheda collaboratore, rese da sole. La pagina ha i suoi
 * test, ma non mostra mai tutte le varianti di una cella: qui si fissano quelle.
 */
const intervention: InterventionDto = {
    id: 12,
    type: "customer_site",
    description: "Sostituito l'alimentatore",
    status: "scheduled",
    settlement: null,
    paymentMethod: "non_paid" as const,
    invoiceNumber: null,
    invoiceDate: null,
    interventionDate: "2026-09-14",
    startTime: "13:00:00",
    endTime: "14:30:00",
    customerId: 3,
    collaboratorId: 5,
    contractId: null,
    customer: "Mario Rossi",
    customerPhone: null,
    collaborator: "Anna",
    price: null,
    problem: null,
    deviceId: null,
    device: null,
    issueId: null,
    issue: null,
    password: null,
    dataBackup: false,
    charger: false,
    alerted: false,
    pickedUp: false,
    technicianId: null,
    technicianName: null,
    technicianPrice: null,
    totalPrice: null,
    createdAt: "2026-09-10T08:00:00.000Z",
    updatedAt: null,
};

const renderCell = <Row,>(columns: { key: string; render: (row: Row) => unknown }[], key: string, row: Row) => {
    const column = columns.find((item) => item.key === key);

    if (!column) {
        throw new Error(`Colonna ${key} assente`);
    }

    return renderWithProviders(<div data-testid="cella">{column.render(row) as React.ReactNode}</div>);
};

const cell = () => screen.getByTestId("cella");

describe("colonne degli interventi del collaboratore", () => {
    it("Data/Orario: data e orario, con l'orario tenuto su una riga", () => {
        renderCell(collaboratorInterventionColumns, "schedule", intervention);

        expect(cell()).toHaveTextContent("14/09/2026 13:00-14:30");
        // In mezza scheda su mobile andava a capo sul trattino: l'orario non si spezza.
        expect(screen.getByText("13:00-14:30")).toHaveClass("whitespace-nowrap");
    });

    it("Data/Orario: senza orario mostra solo la data", () => {
        renderCell(collaboratorInterventionColumns, "schedule", { ...intervention, endTime: null });

        expect(cell()).toHaveTextContent(/^14\/09\/2026$/);
    });

    it("il tipo in parole, e un trattino al posto del telefono mancante", () => {
        const { unmount } = renderCell(collaboratorInterventionColumns, "type", intervention);
        expect(cell()).toHaveTextContent("Intervento in sede");
        unmount();

        renderCell(collaboratorInterventionColumns, "customerPhone", intervention);
        expect(cell()).toHaveTextContent(/^-$/);
    });

    it("lo stato si legge in parole", () => {
        renderCell(collaboratorInterventionColumns, "status", intervention);

        expect(cell()).toHaveTextContent("Aperto");
    });

    it("un intervento in laboratorio senza collaboratore e il suo dispositivo", () => {
        const lab: InterventionDto = {
            ...intervention,
            type: "lab",
            collaboratorId: null,
            collaborator: null,
            device: "iPhone 13",
            issue: "Schermo rotto",
        };
        const { unmount } = renderCell(collaboratorInterventionColumns, "type", lab);
        expect(cell()).toHaveTextContent("Intervento in laboratorio");
        unmount();

        renderCell(collaboratorInterventionColumns, "createdAt", lab);
        expect(cell()).toHaveTextContent(/^10\/09\/2026/);
    });
});
