import { describe, expect, it } from "vitest";
import {
    insertAssistanceContract,
    insertCollaborator,
    insertCustomer,
    insertIntervention,
    insertProvider,
} from "../../test/db/fixtures";
import type { NewIntervention } from "../types";
import { sumContractSeconds } from "./contractHours";

const createContract = async () =>
    insertAssistanceContract({ providerId: (await insertProvider()).id, customerId: (await insertCustomer()).id });

const addIntervention = async (contract: { id: number; customerId: number }, values: Partial<NewIntervention>) =>
    insertIntervention({
        customerId: contract.customerId,
        collaboratorId: (await insertCollaborator()).id,
        contractId: contract.id,
        type: "remote",
        status: "completed",
        interventionDate: "2026-10-10",
        startTime: "00:00",
        endTime: "01:00",
        ...values,
    });

describe("sumContractSeconds", () => {
    it("senza contratti non interroga il database", async () => {
        expect(await sumContractSeconds([], "2026-10")).toEqual([]);
    });

    it("raggruppa per contratto e tipo, separando il mese dal totale e saltando i non completati", async () => {
        const first = await createContract();
        const second = await createContract();

        await addIntervention(first, { endTime: "02:00" });
        await addIntervention(first, { interventionDate: "2026-09-20", endTime: "03:00" });
        await addIntervention(first, { type: "customer_site", endTime: "01:00" });
        await addIntervention(first, { status: "scheduled", endTime: "05:00" });
        await addIntervention(second, { endTime: "01:00" });

        const rows = await sumContractSeconds([first.id, second.id], "2026-10");
        const find = (contractId: number, type: string) =>
            rows.find((row) => row.contractId === contractId && row.type === type);

        expect(find(first.id, "remote")).toMatchObject({ monthSeconds: 7200, totalSeconds: 7200 + 10800 });
        expect(find(first.id, "customer_site")).toMatchObject({ monthSeconds: 3600, totalSeconds: 3600 });
        expect(find(second.id, "remote")).toMatchObject({ monthSeconds: 3600, totalSeconds: 3600 });
        expect(rows).toHaveLength(3);
    });
});
