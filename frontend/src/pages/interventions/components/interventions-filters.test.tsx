import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const isMobile = vi.hoisted(() => ({ value: false }));

vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => isMobile.value }));

import { renderWithProviders } from "@/test/render";
import InterventionsFilters from "./interventions-filters";

const onCollaboratorIdChange = vi.fn();

const renderFilters = (overrides: { myCollaboratorId?: number | null; collaboratorId?: number } = {}) =>
    renderWithProviders(
        <InterventionsFilters
            searchText=""
            onSearchTextChange={vi.fn()}
            statusFilter="all"
            onStatusFilterChange={vi.fn()}
            typeFilter="all"
            onTypeFilterChange={vi.fn()}
            sortOption="createdAt:desc"
            onSortOptionChange={vi.fn()}
            dateFrom={undefined}
            onDateFromChange={vi.fn()}
            dateTo={undefined}
            onDateToChange={vi.fn()}
            onClearDates={vi.fn()}
            myCollaboratorId={5}
            collaboratorId={undefined}
            onCollaboratorIdChange={onCollaboratorIdChange}
            onRefresh={vi.fn()}
            {...overrides}
        />
    );

beforeEach(() => {
    vi.clearAllMocks();
    isMobile.value = false;
});

describe("InterventionsFilters: date", () => {
    it("dice che il filtro è sulla data di creazione, non su quella della colonna Data/Orario", () => {
        renderFilters();

        expect(screen.getByRole("button", { name: "Creato dal" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Creato al" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Data di inizio" })).not.toBeInTheDocument();
    });
});

describe("InterventionsFilters: I miei interventi", () => {
    it("non c'è se l'account non ha un collaboratore collegato", () => {
        renderFilters({ myCollaboratorId: null });

        expect(screen.queryByRole("button", { name: "I miei interventi" })).not.toBeInTheDocument();
    });

    it("attiva il filtro sul collaboratore dell'account", async () => {
        renderFilters();

        const toggle = screen.getByRole("button", { name: "I miei interventi" });
        expect(toggle).toHaveAttribute("aria-pressed", "false");

        await userEvent.click(toggle);

        expect(onCollaboratorIdChange).toHaveBeenCalledWith(5);
    });

    it("è premuto quando il filtro è sul proprio collaboratore, e un altro clic lo toglie", async () => {
        renderFilters({ collaboratorId: 5 });

        const toggle = screen.getByRole("button", { name: "I miei interventi" });
        expect(toggle).toHaveAttribute("aria-pressed", "true");

        await userEvent.click(toggle);

        expect(onCollaboratorIdChange).toHaveBeenCalledWith(undefined);
    });

    it("non risulta premuto se il filtro è su un altro collaboratore", () => {
        renderFilters({ collaboratorId: 9 });

        expect(screen.getByRole("button", { name: "I miei interventi" })).toHaveAttribute("aria-pressed", "false");
    });

    it("su telefono sta nel pannello dei filtri e conta come filtro attivo", async () => {
        isMobile.value = true;
        renderFilters({ collaboratorId: 5 });

        expect(screen.queryByRole("button", { name: "I miei interventi" })).not.toBeInTheDocument();

        await userEvent.click(screen.getByRole("button", { name: "Filtri, 1 attivo" }));

        expect(await screen.findByRole("button", { name: "I miei interventi" })).toHaveAttribute(
            "aria-pressed",
            "true"
        );
    });
});
