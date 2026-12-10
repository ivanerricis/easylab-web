import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { PHONE_INVALID_MESSAGE } from "./phone";

// Il query layer, i servizi PDF e la config del laboratorio sono mockati: questo test
// copre routing, validazione e composizione dei dati senza Postgres né pdfmake.
vi.mock("../db/queries/customer", () => ({
    listCustomers: vi.fn(),
    getCustomerById: vi.fn(),
    createCustomer: vi.fn(),
    updateCustomerById: vi.fn(),
    deleteCustomerById: vi.fn(),
}));

vi.mock("../db/queries/report", () => ({
    listReports: vi.fn(),
}));

vi.mock("../db/queries/intervention", () => ({
    listInterventions: vi.fn(),
}));

vi.mock("../db/queries/contract", () => ({
    listContracts: vi.fn(),
}));

vi.mock("../db/queries/customerDevice", () => ({
    listDevicesOfContracts: vi.fn(async () => new Map()),
}));

vi.mock("../services/contractPdf", () => ({
    createCustomerContractsPdfBuffer: vi.fn(),
}));

vi.mock("../services/reportPdf", () => ({
    createCustomerReportsPdfBuffer: vi.fn(),
}));

vi.mock("../services/interventionPdf", () => ({
    createCustomerInterventionsPdfBuffer: vi.fn(),
}));

vi.mock("../config/lab", () => ({
    getLabConfig: vi.fn(),
    getAppTimeZone: vi.fn(async () => "Europe/Rome"),
}));

import {
    createCustomer,
    deleteCustomerById,
    getCustomerById,
    listCustomers,
    updateCustomerById,
} from "../db/queries/customer";
import { listContracts } from "../db/queries/contract";
import { listReports } from "../db/queries/report";
import { createCustomerContractsPdfBuffer } from "../services/contractPdf";
import { listInterventions } from "../db/queries/intervention";
import { createCustomerReportsPdfBuffer } from "../services/reportPdf";
import { createCustomerInterventionsPdfBuffer } from "../services/interventionPdf";
import { getLabConfig } from "../config/lab";
import customersRouter from "./customers";
import { errorHandler } from "../middleware/errorHandler";
import { exportRowLimit } from "../db/queries/pagination";

const buildApp = () => {
    const app = express();
    app.use(express.json());
    app.use("/api/customers", customersRouter);
    app.use(errorHandler);
    return app;
};

const customer = {
    id: 5,
    firstName: "Mario",
    lastName: "Rossi",
    phoneNumber: "0212345678",
    phoneNumberSecondary: null,
    email: "mario@example.com",
    city: "Milano",
    kind: "private",
    companyName: null,
    created_at: new Date(),
    updated_at: null,
};

const labConfig = {
    labName: "Laboratorio",
    labEmail: "info@lab.it",
    labAddress: "Via Roma 1",
    labPhone: "0212345678",
    timeZone: "Europe/Rome",
};

describe("customers router", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getLabConfig).mockResolvedValue(labConfig as never);
    });

    it("restituisce la lista non paginata quando mancano page/pageSize", async () => {
        vi.mocked(listCustomers).mockResolvedValue([customer] as never);

        const response = await request(buildApp()).get("/api/customers");

        expect(response.status).toBe(200);
        expect(response.body).toHaveLength(1);
    });

    it("calcola totalPages quando la lista è paginata", async () => {
        vi.mocked(listCustomers).mockResolvedValue({ items: [customer], totalItems: 15 } as never);

        const response = await request(buildApp()).get("/api/customers?page=2&pageSize=10");

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ totalItems: 15, page: 2, pageSize: 10, totalPages: 2 });
    });

    it("esporta i clienti come CSV con intestazione italiana e filtro di ricerca", async () => {
        vi.mocked(listCustomers).mockResolvedValue([customer] as never);

        const response = await request(buildApp()).get("/api/customers/export.csv?search=mario");

        expect(response.status).toBe(200);
        expect(response.headers["content-type"]).toContain("text/csv");
        expect(response.headers["content-disposition"]).toContain("clienti.csv");
        expect(listCustomers).toHaveBeenCalledWith({ search: "mario", unpaginatedLimit: exportRowLimit });
        expect(response.text).toContain(
            "ID;Tipo;Azienda;Nome;Cognome;Email;Telefono;Telefono secondario;Città;Creato il"
        );
        expect(response.text).toContain('5;Privato;;Mario;Rossi;mario@example.com;"=""0212345678""";;Milano;');
    });

    it("risponde 404 quando il cliente non esiste", async () => {
        vi.mocked(getCustomerById).mockResolvedValue([] as never);

        const response = await request(buildApp()).get("/api/customers/999");

        expect(response.status).toBe(404);
        expect(response.body.message).toBe("Cliente non trovato");
    });

    it("crea un cliente e risponde 201", async () => {
        vi.mocked(createCustomer).mockResolvedValue([customer] as never);

        const response = await request(buildApp())
            .post("/api/customers")
            .send({ firstName: "Mario", phoneNumber: "0212345678" });

        expect(response.status).toBe(201);
        expect(createCustomer).toHaveBeenCalledWith(
            { firstName: "Mario", phoneNumber: "0212345678" },
            expect.anything()
        );
    });

    it("crea un'azienda con ragione sociale e referente", async () => {
        vi.mocked(createCustomer).mockResolvedValue([customer] as never);

        const response = await request(buildApp())
            .post("/api/customers")
            .send({ kind: "company", companyName: "  Acme Srl ", firstName: "Mario", phoneNumber: "0212345678" });

        expect(response.status).toBe(201);
        expect(createCustomer).toHaveBeenCalledWith(
            { kind: "company", companyName: "Acme Srl", firstName: "Mario", phoneNumber: "0212345678" },
            expect.anything()
        );
    });

    it("crea un'azienda senza nome del referente (vuoto vale null)", async () => {
        vi.mocked(createCustomer).mockResolvedValue([customer] as never);

        const response = await request(buildApp())
            .post("/api/customers")
            .send({ kind: "company", companyName: "Acme Srl", firstName: "  ", phoneNumber: "0212345678" });

        expect(response.status).toBe(201);
        expect(createCustomer).toHaveBeenCalledWith(
            { kind: "company", companyName: "Acme Srl", firstName: null, phoneNumber: "0212345678" },
            expect.anything()
        );
    });

    it("rifiuta in creazione un privato senza nome", async () => {
        const response = await request(buildApp())
            .post("/api/customers")
            .send({ kind: "private", firstName: " ", phoneNumber: "0212345678" });

        expect(response.status).toBe(400);
        expect(createCustomer).not.toHaveBeenCalled();
    });

    it("svuota la ragione sociale di un privato", async () => {
        vi.mocked(createCustomer).mockResolvedValue([customer] as never);

        const response = await request(buildApp())
            .post("/api/customers")
            .send({ kind: "private", companyName: "Acme Srl", firstName: "Mario", phoneNumber: "0212345678" });

        expect(response.status).toBe(201);
        expect(createCustomer).toHaveBeenCalledWith(
            { kind: "private", companyName: null, firstName: "Mario", phoneNumber: "0212345678" },
            expect.anything()
        );
    });

    it("rifiuta un tipo di cliente sconosciuto", async () => {
        const response = await request(buildApp())
            .post("/api/customers")
            .send({ kind: "ente", firstName: "Mario", phoneNumber: "0212345678" });

        expect(response.status).toBe(400);
        expect(createCustomer).not.toHaveBeenCalled();
    });

    it("cambiando un'azienda in privato in modifica azzera la ragione sociale", async () => {
        vi.mocked(updateCustomerById).mockResolvedValue([customer] as never);

        const response = await request(buildApp()).put("/api/customers/5").send({ kind: "private" });

        expect(response.status).toBe(200);
        expect(updateCustomerById).toHaveBeenCalledWith(5, { kind: "private", companyName: null });
    });

    it("passa il filtro per tipo alla lista e ignora un valore sconosciuto", async () => {
        vi.mocked(listCustomers).mockResolvedValue([] as never);

        await request(buildApp()).get("/api/customers?kind=company");
        expect(listCustomers).toHaveBeenLastCalledWith({ kind: "company" });

        const response = await request(buildApp()).get("/api/customers?kind=boh");
        expect(response.status).toBe(200);
        expect(vi.mocked(listCustomers).mock.lastCall?.[0]).not.toHaveProperty("kind", "boh");
    });

    it("rifiuta la creazione con firstName vuoto", async () => {
        const response = await request(buildApp())
            .post("/api/customers")
            .send({ firstName: "   ", phoneNumber: "0212345678" });

        expect(response.status).toBe(400);
        expect(createCustomer).not.toHaveBeenCalled();
    });

    // Il primo numero è obbligatorio come il nome: un cliente senza va contattato per forza.
    // Il secondo resta sempre facoltativo (non verificato qui: vedi i test sull'update).
    it("rifiuta la creazione senza il primo numero di telefono", async () => {
        const response = await request(buildApp()).post("/api/customers").send({ firstName: "Mario" });

        expect(response.status).toBe(400);
        expect(createCustomer).not.toHaveBeenCalled();
    });

    it("rifiuta la creazione con un campo sconosciuto", async () => {
        const response = await request(buildApp())
            .post("/api/customers")
            .send({ firstName: "Mario", phoneNumber: "0212345678", nickname: "Mari" });

        expect(response.status).toBe(400);
        expect(createCustomer).not.toHaveBeenCalled();
    });

    it("aggiorna un cliente esistente", async () => {
        vi.mocked(updateCustomerById).mockResolvedValue([customer] as never);

        const response = await request(buildApp()).put("/api/customers/5").send({ city: "Roma" });

        expect(response.status).toBe(200);
        expect(updateCustomerById).toHaveBeenCalledWith(5, { city: "Roma" });
    });

    it("rifiuta un update senza campi", async () => {
        const response = await request(buildApp()).put("/api/customers/5").send({});

        expect(response.status).toBe(400);
        expect(updateCustomerById).not.toHaveBeenCalled();
    });

    it("rifiuta un update che azzera il primo numero di telefono", async () => {
        const response = await request(buildApp()).put("/api/customers/5").send({ phoneNumber: null });

        expect(response.status).toBe(400);
        expect(updateCustomerById).not.toHaveBeenCalled();
    });

    /**
     * Prima la regola era "almeno uno dei due", verificata sul corpo *parziale* della
     * richiesta: una PUT che toccava solo il secondo numero veniva rifiutata anche con il
     * primo già salvato. Ora il secondo è sempre facoltativo, quindi questa PUT passa.
     */
    it("accetta un update che tocca solo il secondo numero di telefono, anche per azzerarlo", async () => {
        vi.mocked(updateCustomerById).mockResolvedValue([customer] as never);

        const response = await request(buildApp()).put("/api/customers/5").send({ phoneNumberSecondary: null });

        expect(response.status).toBe(200);
        expect(updateCustomerById).toHaveBeenCalledWith(5, { phoneNumberSecondary: null });
    });

    it.each(["00000", "333/1234567", "(081) 1234567", "abc123456", "1234567890123456"])(
        "rifiuta un telefono non valido (%s) su create e update, con il messaggio in italiano",
        async (phoneNumber) => {
            const created = await request(buildApp()).post("/api/customers").send({ firstName: "Mario", phoneNumber });
            const updated = await request(buildApp()).put("/api/customers/5").send({ phoneNumber });
            const secondary = await request(buildApp())
                .put("/api/customers/5")
                .send({ phoneNumberSecondary: phoneNumber });

            for (const response of [created, updated, secondary]) {
                expect(response.status).toBe(400);
                expect(response.body.message).toBe(PHONE_INVALID_MESSAGE);
            }

            expect(createCustomer).not.toHaveBeenCalled();
            expect(updateCustomerById).not.toHaveBeenCalled();
        }
    );

    it("accetta un telefono valido con + iniziale, spazi, trattini e punti, e lo ripulisce", async () => {
        vi.mocked(updateCustomerById).mockResolvedValue([customer] as never);

        const response = await request(buildApp()).put("/api/customers/5").send({ phoneNumber: " +39 081-123.4567 " });

        expect(response.status).toBe(200);
        expect(updateCustomerById).toHaveBeenCalledWith(5, { phoneNumber: "+39 081-123.4567" });
    });

    it("una PUT che non include il telefono non dipende dal valore salvato (anche un segnaposto)", async () => {
        vi.mocked(updateCustomerById).mockResolvedValue([{ ...customer, phoneNumber: "00000" }] as never);

        const response = await request(buildApp()).put("/api/customers/5").send({ city: "Roma" });

        expect(response.status).toBe(200);
        expect(updateCustomerById).toHaveBeenCalledWith(5, { city: "Roma" });
    });

    it("risponde 404 sull'update di un id inesistente", async () => {
        vi.mocked(updateCustomerById).mockResolvedValue([] as never);

        const response = await request(buildApp()).put("/api/customers/999").send({ city: "Roma" });

        expect(response.status).toBe(404);
    });

    it("elimina un cliente esistente", async () => {
        vi.mocked(deleteCustomerById).mockResolvedValue([customer] as never);

        const response = await request(buildApp()).delete("/api/customers/5");

        expect(response.status).toBe(200);
        expect(deleteCustomerById).toHaveBeenCalledWith(5);
    });

    it("risponde 404 sulla cancellazione di un id inesistente", async () => {
        vi.mocked(deleteCustomerById).mockResolvedValue([] as never);

        const response = await request(buildApp()).delete("/api/customers/999");

        expect(response.status).toBe(404);
    });

    it("propaga la violazione di FK all'errorHandler come 400", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(deleteCustomerById).mockRejectedValue(
            Object.assign(new Error('update or delete on table "customer" violates foreign key constraint'), {
                code: "23503",
                constraint: "report_customer_id_customer_id_fk",
            })
        );

        const response = await request(buildApp()).delete("/api/customers/5");

        expect(response.status).toBe(400);
        expect(response.body.message).toContain("Impossibile eliminare il cliente");
    });

    describe("stampa PDF report del cliente", () => {
        it("risponde 404 quando il cliente non esiste", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([] as never);

            const response = await request(buildApp()).get("/api/customers/999/reports/print");

            expect(response.status).toBe(404);
            expect(listReports).not.toHaveBeenCalled();
        });

        it("rifiuta un intervallo di date mal formattato", async () => {
            const response = await request(buildApp()).get("/api/customers/5/reports/print?dateFrom=not-a-date");

            expect(response.status).toBe(400);
            expect(getCustomerById).not.toHaveBeenCalled();
        });

        it("genera il PDF passando intestazione, intervallo e report mappati", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([customer] as never);
            vi.mocked(listReports).mockResolvedValue([
                {
                    id: 42,
                    createdAt: new Date("2026-01-15"),
                    device: "iPhone 12",
                    issue: "Schermo rotto",
                    // Il problema come lo calcola ormai `listReports` (`issueTextExpr`): la
                    // descrizione scritta a mano se c'è, altrimenti l'etichetta del difetto.
                    // Qui non c'è una descrizione, quindi coincide con l'etichetta.
                    issueText: "Schermo rotto",
                    settlement: "paid",
                    alerted: false,
                    paymentMethod: "cash",
                    totalPrice: 8000,
                },
            ] as never);
            vi.mocked(createCustomerReportsPdfBuffer).mockResolvedValue(Buffer.from("pdf") as never);

            const response = await request(buildApp()).get(
                "/api/customers/5/reports/print?dateFrom=2026-01-01&dateTo=2026-01-31"
            );

            expect(response.status).toBe(200);
            expect(response.headers["content-type"]).toContain("application/pdf");
            expect(response.headers["content-disposition"]).toContain("customer-5-reports.pdf");
            expect(listReports).toHaveBeenCalledWith({
                customerId: 5,
                dateFrom: "2026-01-01",
                dateTo: "2026-01-31",
                timeZone: "Europe/Rome",
                unpaginatedLimit: expect.objectContaining({ maxRows: 2000, onOverflow: "reject" }),
            });
            expect(createCustomerReportsPdfBuffer).toHaveBeenCalledWith(
                expect.objectContaining({
                    customerId: 5,
                    customerName: "Mario Rossi",
                    reportCount: 1,
                    rangeLabel: expect.stringContaining("2026"),
                    reports: [
                        expect.objectContaining({
                            id: 42,
                            deviceName: "iPhone 12",
                            issueDescription: "Schermo rotto",
                            settlement: "paid",
                            paymentMethod: "cash",
                            totalPrice: 8000,
                        }),
                    ],
                })
            );
        });

        // listReports torna items+totalItems solo quando gli arrivano page/pageSize: la
        // stampa non li passa mai, ma il ramo va comunque coperto perché la funzione è
        // condivisa con le rotte paginate.
        it("gestisce anche un risultato paginato di listReports", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([customer] as never);
            vi.mocked(listReports).mockResolvedValue({ items: [], totalItems: 0 } as never);
            vi.mocked(createCustomerReportsPdfBuffer).mockResolvedValue(Buffer.from("pdf") as never);

            const response = await request(buildApp()).get("/api/customers/5/reports/print");

            expect(response.status).toBe(200);
            expect(createCustomerReportsPdfBuffer).toHaveBeenCalledWith(
                expect.objectContaining({ reportCount: 0, reports: [] })
            );
        });
    });

    describe("stampa PDF interventi del cliente", () => {
        it("risponde 404 quando il cliente non esiste", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([] as never);

            const response = await request(buildApp()).get("/api/customers/999/interventions/print");

            expect(response.status).toBe(404);
            expect(listInterventions).not.toHaveBeenCalled();
        });

        it("genera il PDF passando intestazione e interventi mappati", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([customer] as never);
            vi.mocked(listInterventions).mockResolvedValue([
                {
                    id: 7,
                    createdAt: new Date("2026-02-01"),
                    type: "customer_site",
                    status: "completed",
                    description: "Sostituzione batteria",
                    interventionDate: "2026-02-05",
                    startTime: "09:00:00",
                    endTime: "10:00:00",
                },
            ] as never);
            vi.mocked(createCustomerInterventionsPdfBuffer).mockResolvedValue(Buffer.from("pdf") as never);

            const response = await request(buildApp()).get("/api/customers/5/interventions/print");

            expect(response.status).toBe(200);
            expect(response.headers["content-type"]).toContain("application/pdf");
            expect(response.headers["content-disposition"]).toContain("customer-5-interventions.pdf");
            expect(listInterventions).toHaveBeenCalledWith({
                customerId: 5,
                dateFrom: undefined,
                dateTo: undefined,
                timeZone: "Europe/Rome",
                unpaginatedLimit: expect.objectContaining({ maxRows: 2000, onOverflow: "reject" }),
            });
            expect(createCustomerInterventionsPdfBuffer).toHaveBeenCalledWith(
                expect.objectContaining({
                    customerId: 5,
                    interventionCount: 1,
                    interventions: [
                        expect.objectContaining({
                            id: 7,
                            type: "customer_site",
                            status: "completed",
                            description: "Sostituzione batteria",
                            scheduleLabel: expect.stringContaining("09:00-10:00"),
                        }),
                    ],
                })
            );
        });
    });

    describe("stampa PDF contratti del cliente", () => {
        it("risponde 404 quando il cliente non esiste", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([] as never);

            const response = await request(buildApp()).get("/api/customers/999/contracts/print");

            expect(response.status).toBe(404);
            expect(response.body).toEqual({ message: "Cliente non trovato" });
            expect(listContracts).not.toHaveBeenCalled();
        });

        it("genera il PDF con i contratti dal più recente, stato effettivo e date", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([customer] as never);
            vi.mocked(listContracts).mockResolvedValue([
                {
                    id: 2,
                    type: "assistance",
                    status: "active",
                    effectiveStatus: "expired",
                    providerName: "Acme Srl",
                    package: "ready_20",
                    includedHours: 20,
                    priceCents: 50000,
                    startDate: "2025-10-01",
                    endDate: "2026-04-01",
                },
                {
                    id: 8,
                    type: "rental",
                    status: "draft",
                    effectiveStatus: "draft",
                    providerName: "Beta Spa",
                    package: null,
                    includedHours: null,
                    priceCents: null,
                    startDate: "2026-10-01",
                    endDate: "2027-04-01",
                },
            ] as never);
            vi.mocked(createCustomerContractsPdfBuffer).mockResolvedValue(Buffer.from("pdf") as never);

            const response = await request(buildApp()).get("/api/customers/5/contracts/print");

            expect(response.status).toBe(200);
            expect(response.headers["content-type"]).toContain("application/pdf");
            expect(response.headers["content-disposition"]).toBe("inline; filename=contratti-cliente-5.pdf");
            expect(listContracts).toHaveBeenCalledWith({ customerId: 5, timeZone: "Europe/Rome" });
            expect(createCustomerContractsPdfBuffer).toHaveBeenCalledWith(
                expect.objectContaining({
                    customerId: 5,
                    contractCount: 2,
                    contracts: [
                        expect.objectContaining({ id: 8, status: "draft", assistance: null }),
                        expect.objectContaining({
                            id: 2,
                            // Lo stato effettivo, non quello salvato.
                            status: "expired",
                            assistance: { package: "ready_20", includedHours: 20, priceCents: 50000 },
                            startDateLabel: expect.stringContaining("2025"),
                            endDateLabel: expect.stringContaining("2026"),
                        }),
                    ],
                })
            );
        });

        it("genera comunque il PDF per un cliente senza contratti", async () => {
            vi.mocked(getCustomerById).mockResolvedValue([customer] as never);
            vi.mocked(listContracts).mockResolvedValue({ items: [], totalItems: 0 } as never);
            vi.mocked(createCustomerContractsPdfBuffer).mockResolvedValue(Buffer.from("pdf") as never);

            const response = await request(buildApp()).get("/api/customers/5/contracts/print");

            expect(response.status).toBe(200);
            expect(createCustomerContractsPdfBuffer).toHaveBeenCalledWith(
                expect.objectContaining({ contractCount: 0, contracts: [] })
            );
        });
    });
});
