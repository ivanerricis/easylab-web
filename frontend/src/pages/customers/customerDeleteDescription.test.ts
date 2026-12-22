import { describe, expect, it } from "vitest";
import { customerDeleteDescription } from "./customerDeleteDescription";

describe("customerDeleteDescription", () => {
    it("elenca solo quello che c'è, con singolare e plurale", () => {
        expect(customerDeleteDescription("Mario Rossi", { interventions: 12, contracts: 2, devices: 3 })).toContain(
            "Ha collegati 12 interventi, 2 contratti e 3 dispositivi"
        );
        expect(customerDeleteDescription("Mario Rossi", { interventions: 1, contracts: 0, devices: 0 })).toContain(
            "Ha collegati 1 intervento"
        );
    });

    it("conta anche i file, quando il numero è noto", () => {
        expect(
            customerDeleteDescription("Mario Rossi", { interventions: 0, contracts: 0, devices: 1, files: 4 })
        ).toContain("Ha collegati 1 dispositivo e 4 file");
        expect(customerDeleteDescription("Mario Rossi", { interventions: 0, contracts: 0, devices: 0 })).not.toContain(
            "file"
        );
    });

    it("senza nulla di collegato è la domanda semplice", () => {
        expect(customerDeleteDescription("Mario Rossi", { interventions: 0, contracts: 0, devices: 0 })).toBe(
            "Sei sicuro di voler eliminare il cliente Mario Rossi?"
        );
    });

    it("con numeri non noti avverte della regola in generale", () => {
        expect(customerDeleteDescription("Mario Rossi")).toContain("l'eliminazione viene rifiutata");
        expect(customerDeleteDescription("Mario Rossi", { interventions: 2, devices: 0 })).toContain("rifiutata");
    });
});
