import type { NextFunction, Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { errorHandler } from "../../middleware/errorHandler";
import { db, pool } from "../index";
import { assistanceHoursAlertTable } from "../schema";
import {
    insertAssistanceContract,
    insertContract,
    insertCustomer,
    insertDevice,
    insertIntervention,
    insertIssue,
    insertProvider,
    insertLabIntervention,
    insertTechnician,
} from "../../test/db/fixtures";
import { deleteCollaboratorById } from "./collaborator";
import { deleteContractById } from "./contract";
import { deleteCustomerById } from "./customer";
import { deleteDeviceById } from "./device";
import { deleteIssueById } from "./issue";
import { deleteTechnicianById } from "./technician";
import { deleteProviderById } from "./provider";

/**
 * Cosa succede a eliminare un cliente, un collaboratore, un dispositivo o un guasto ancora
 * referenziato da un intervento (laboratori compresi: dispositivo, difetto e tecnico esterno). Nessuna delle chiavi esterne coinvolte è in
 * cascata (vedi `drizzle/0000_mushy_morph.sql`, `0011_add_intervention.sql`,
 * `0012_intervention_collaborator.sql`: tutte `ON DELETE no action`), quindi Postgres deve
 * rifiutare la cancellazione con una violazione di chiave esterna (23503).
 *
 * Ogni test spinge l'errore vero di Postgres dentro `errorHandler` (lo stesso middleware che
 * traduce ogni eccezione della API in risposta HTTP), invece di limitarsi al `rejects`: un mock
 * del database — come `errorHandler.test.ts` — non può accorgersi se il nome del vincolo
 * generato da una migration diverge da quello scritto a mano nella mappa `FK_MESSAGES`. Se
 * divergesse, qui il messaggio tornerebbe quello generico ("Riferimento non valido") invece di
 * quello specifico, e il test lo direbbe.
 */
const createResponse = () => {
    const res = {
        locals: {} as Record<string, unknown>,
        statusCode: 0,
        body: undefined as unknown,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: unknown) {
            this.body = payload;
            return this;
        },
    };

    return res as unknown as Response & { statusCode: number; body: { message: string } };
};

/** Cattura l'errore vero sollevato da `remove`, e ne fa passare la risposta HTTP che ne uscirebbe. */
const deleteAndTranslate = async (remove: () => Promise<unknown>) => {
    const error = await remove().then(
        () => {
            throw new Error("la cancellazione doveva fallire per il vincolo di chiave esterna");
        },
        (caught: unknown) => caught
    );

    const res = createResponse();
    errorHandler(error, {} as Request, res, (() => {}) as NextFunction);
    return res;
};

describe("eliminare un'anagrafica ancora referenziata da un laboratorio", () => {
    it("il dispositivo: 400 con il messaggio sul laboratorio, non il dettaglio Postgres", async () => {
        const lab = await insertLabIntervention();

        const res = await deleteAndTranslate(() => deleteDeviceById(lab.deviceId!));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe(
            "Impossibile eliminare il dispositivo: è ancora associato a uno o più laboratori."
        );
    });

    it("il guasto: 400 con il messaggio sul laboratorio", async () => {
        const lab = await insertLabIntervention();

        const res = await deleteAndTranslate(() => deleteIssueById(lab.issueId!));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Impossibile eliminare il guasto: è ancora associato a uno o più laboratori.");
    });

    it("il tecnico esterno: 400 con il messaggio sul laboratorio", async () => {
        const technician = await insertTechnician();
        await insertLabIntervention({ technicianId: technician.id });

        const res = await deleteAndTranslate(() => deleteTechnicianById(technician.id));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Impossibile eliminare il tecnico: è ancora assegnato a uno o più laboratori.");
    });
});

describe("eliminare un'anagrafica ancora referenziata da un intervento", () => {
    it("il cliente: 400 con il messaggio sull'intervento", async () => {
        const intervention = await insertIntervention();

        const res = await deleteAndTranslate(() => deleteCustomerById(intervention.customerId));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe(
            "Impossibile eliminare il cliente: prima vanno eliminati i dati collegati (1 intervento)."
        );
    });

    // Il caso del 2026-12-11: nel database di sviluppo mancava il vincolo, e due clienti sono stati
    // eliminati lasciando i loro interventi senza cliente. Il rifiuto non deve dipendere dal vincolo.
    it("il cliente resta anche se al database manca la chiave esterna dell'intervento", async () => {
        const intervention = await insertIntervention();
        await pool.query('ALTER TABLE "intervention" DROP CONSTRAINT "intervention_customer_id_customer_id_fk"');

        try {
            const res = await deleteAndTranslate(() => deleteCustomerById(intervention.customerId));

            expect(res.statusCode).toBe(400);
            const { rows } = await pool.query("select count(*)::int as n from customer where id = $1", [
                intervention.customerId,
            ]);
            expect(rows[0].n).toBe(1);
        } finally {
            await pool.query(
                'ALTER TABLE "intervention" ADD CONSTRAINT "intervention_customer_id_customer_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action'
            );
        }
    });

    it("il messaggio elenca tutto quello che è collegato, non solo il primo vincolo", async () => {
        const contract = await insertContract();
        await insertIntervention({ customerId: contract.customerId });
        await insertIntervention({ customerId: contract.customerId });

        const res = await deleteAndTranslate(() => deleteCustomerById(contract.customerId));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe(
            "Impossibile eliminare il cliente: prima vanno eliminati i dati collegati (2 interventi e 1 contratto)."
        );
    });

    it("il collaboratore: 400 con il messaggio sull'intervento", async () => {
        const intervention = await insertIntervention();

        const res = await deleteAndTranslate(() => deleteCollaboratorById(intervention.collaboratorId!));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe(
            "Impossibile eliminare il collaboratore: è ancora associato a uno o più interventi."
        );
    });
});

describe("eliminare cliente, fornitore o contratto ancora referenziati da un contratto", () => {
    it("il cliente con un contratto: 400 con il messaggio sul contratto", async () => {
        const contract = await insertContract();

        const res = await deleteAndTranslate(() => deleteCustomerById(contract.customerId));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe(
            "Impossibile eliminare il cliente: prima vanno eliminati i dati collegati (1 contratto)."
        );
    });

    it("il fornitore con un contratto: 400 con il messaggio sul contratto", async () => {
        const contract = await insertContract();

        const res = await deleteAndTranslate(() => deleteProviderById(contract.providerId));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Impossibile eliminare il fornitore: è ancora associato a uno o più contratti.");
    });

    it("il contratto con un intervento collegato: 400 con il messaggio sull'intervento", async () => {
        const contract = await insertContract();
        await insertIntervention({ customerId: contract.customerId, contractId: contract.id });

        const res = await deleteAndTranslate(() => deleteContractById(contract.id));

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toBe("Impossibile eliminare il contratto: è ancora collegato a uno o più interventi.");
    });

    it("il contratto senza interventi si elimina e porta con sé assistenza e avvisi", async () => {
        const contract = await insertAssistanceContract();
        await db
            .insert(assistanceHoursAlertTable)
            .values({ contractId: contract.id, month: "2026-10-01", kind: "warning" });

        await expect(deleteContractById(contract.id)).resolves.toHaveLength(1);

        const { rows } = await pool.query(
            "select (select count(*) from assistance)::int as assistance, (select count(*) from assistance_hours_alert)::int as alerts"
        );
        expect(rows[0]).toEqual({ assistance: 0, alerts: 0 });
    });

    it("cliente e fornitore senza contratti si eliminano normalmente", async () => {
        const customer = await insertCustomer();
        const provider = await insertProvider();

        await expect(deleteCustomerById(customer.id)).resolves.toHaveLength(1);
        await expect(deleteProviderById(provider.id)).resolves.toHaveLength(1);
    });
});

describe("eliminare un'anagrafica non referenziata", () => {
    it("un cliente, un dispositivo e un guasto senza interventi si eliminano normalmente", async () => {
        const customer = await insertCustomer();
        const device = await insertDevice();
        const issue = await insertIssue();

        await expect(deleteCustomerById(customer.id)).resolves.toHaveLength(1);
        await expect(deleteDeviceById(device.id)).resolves.toHaveLength(1);
        await expect(deleteIssueById(issue.id)).resolves.toHaveLength(1);
    });
});
