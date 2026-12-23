import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";

// Come negli altri test di rotta: il query layer è mockato. Le query vere (stato effettivo,
// filtri, transazione) sono coperte da `db/queries/contract.db.test.ts`.
vi.mock("../db/queries/contract", () => ({
    listContracts: vi.fn(),
    getContractById: vi.fn(),
    hasLinkedInterventions: vi.fn(),
    createContract: vi.fn(),
    updateContractById: vi.fn(),
    deleteContractById: vi.fn(),
    getSignedContract: vi.fn(),
    saveSignedContract: vi.fn(),
    deleteSignedContract: vi.fn(),
}));

// Collegamenti ai dispositivi: le query vere (differenza, chiavi composte) le prova
// `db/queries/customerDevice.db.test.ts`.
vi.mock("../db/queries/customerDevice", () => ({
    listDevicesOfContracts: vi.fn(),
    findCustomerDeviceIdsOfCustomer: vi.fn(),
}));

// Il calendario di fatturazione vero lo prova `services/rentalBilling.db.test.ts`.
vi.mock("../db/queries/rentalBilling", () => ({ getNextRentalBillingDate: vi.fn() }));

vi.mock("../services/emailManager", () => ({ sendEmail: vi.fn() }));
vi.mock("../services/logoManager", () => ({ loadPrintableLogo: vi.fn() }));

// I file su disco li coprono i test di `signedContractFiles`: qui conta l'ordine delle chiamate.
const stagedFile = vi.hoisted(() => ({ commit: vi.fn(), discard: vi.fn() }));
vi.mock("../services/signedContractFiles", () => ({
    stageSignedContractFile: vi.fn(async () => stagedFile),
    readSignedContractFile: vi.fn(),
    removeSignedContractFile: vi.fn(),
}));

// Le ore (query sugli interventi e avvisi) sono coperte da `services/assistanceHours.db.test.ts`.
vi.mock("../services/assistanceHours", async (importOriginal) => ({
    // `consumingInterventionTypes` è la tabella vera: serve a tradurre gli interventi coperti.
    ...(await importOriginal<typeof import("../services/assistanceHours")>()),
    getContractHoursSummary: vi.fn(),
    resetAssistanceAlerts: vi.fn(),
}));

// Le ore della lista: la query vera la prova `db/queries/contractHours.db.test.ts`.
vi.mock("../db/queries/contractHours", () => ({ sumContractSeconds: vi.fn() }));

vi.mock("../services/pdf/pdfPool", () => vi.importActual("../test/inlinePdfPool"));
vi.mock("../services/contractPdf", () => ({ createContractPdfBuffer: vi.fn() }));
vi.mock("../db/queries/customer", () => ({ getCustomerById: vi.fn() }));
vi.mock("../db/queries/provider", () => ({ getProviderById: vi.fn() }));

vi.mock("../config/lab", () => ({
    getLabConfig: vi.fn(),
    getAppTimeZone: vi.fn(async () => "Europe/Rome"),
}));

import {
    createContract,
    deleteContractById,
    deleteSignedContract,
    getContractById,
    getSignedContract,
    hasLinkedInterventions,
    listContracts,
    saveSignedContract,
    updateContractById,
} from "../db/queries/contract";
import { sumContractSeconds } from "../db/queries/contractHours";
import { getNextRentalBillingDate } from "../db/queries/rentalBilling";
import { findCustomerDeviceIdsOfCustomer, listDevicesOfContracts } from "../db/queries/customerDevice";
import { sendEmail } from "../services/emailManager";
import { consumeEmailSendSlot, emailSendMaxPerWindow, resetEmailSendRateLimit } from "../services/emailSendRateLimit";
import { loadPrintableLogo } from "../services/logoManager";
import {
    readSignedContractFile,
    removeSignedContractFile,
    stageSignedContractFile,
} from "../services/signedContractFiles";
import { getCustomerById } from "../db/queries/customer";
import { getProviderById } from "../db/queries/provider";
import { getLabConfig } from "../config/lab";
import { getContractHoursSummary, resetAssistanceAlerts } from "../services/assistanceHours";
import { createContractPdfBuffer } from "../services/contractPdf";
import contractsRouter from "./contracts";
import { errorHandler } from "../middleware/errorHandler";

const buildApp = () => {
    const app = express();
    app.use(express.json());
    app.use("/api/contracts", contractsRouter);
    app.use(errorHandler);
    return app;
};

/** Le colonne del pacchetto personalizzato, vuote per i pacchetti del listino. */
const noCustom = { customPriority: null, customTypology: null, customCoveredTypes: null };

const flatRow = {
    id: 7,
    type: "assistance",
    status: "active",
    effectiveStatus: "active",
    termMonths: 12,
    billingMonths: null,
    note: null,
    startDate: "2026-10-01",
    endDate: "2027-10-01",
    customerId: 3,
    customerName: "Mario Rossi",
    providerId: 2,
    providerName: "Acme Srl",
    package: "ready_20",
    includedHours: 20,
    priceCents: 50000,
    ...noCustom,
    signedFileName: null,
    signedSizeBytes: null,
    signedUploadedAt: null,
    created_at: "2026-10-01T08:00:00.000Z",
    updated_at: null,
};

const dto = {
    id: 7,
    type: "assistance",
    status: "active",
    effectiveStatus: "active",
    termMonths: 12,
    billingMonths: null,
    note: null,
    startDate: "2026-10-01",
    endDate: "2027-10-01",
    customerId: 3,
    customerName: "Mario Rossi",
    providerId: 2,
    providerName: "Acme Srl",
    devices: [],
    assistance: {
        package: "ready_20",
        name: "Pronti Via 20",
        includedHours: 20,
        priceCents: 50000,
        period: "contract",
        priority: 3,
        typology: "Teleassistenza, on site e in laboratorio: hardware, software, formazione",
        coveredInterventionTypes: ["remote", "customer_site", "lab"],
    },
    signedContract: null,
    created_at: "2026-10-01T08:00:00.000Z",
    updated_at: null,
};

const rentalRow = {
    ...flatRow,
    id: 8,
    type: "rental",
    billingMonths: 3,
    package: null,
    includedHours: null,
    priceCents: null,
};

const supportRow = { ...flatRow, package: "support_base", includedHours: 80, priceCents: 160000 };

const assistanceBody = {
    type: "assistance",
    termMonths: 12,
    startDate: "2026-10-01",
    customerId: 3,
    providerId: 2,
    assistance: { package: "ready_20" },
};

const hoursSummary = {
    hours: { period: "month", month: "2026-10", usedHours: 12.5, includedHours: 20, remainingHours: 7.5 },
    monthlyHours: [
        { month: "2026-10", usedHours: 12.5 },
        { month: "2026-09", usedHours: 3 },
    ],
};

describe("contracts router", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getContractHoursSummary).mockResolvedValue(hoursSummary as never);
        vi.mocked(listDevicesOfContracts).mockResolvedValue(new Map());
        vi.mocked(sumContractSeconds).mockResolvedValue([]);
        vi.mocked(findCustomerDeviceIdsOfCustomer).mockResolvedValue([]);
    });

    describe("lettura", () => {
        it("restituisce il contratto con l'assistenza annidata", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);

            const response = await request(buildApp()).get("/api/contracts/7");

            expect(response.status).toBe(200);
            // L'assistenza non ha fatturazione periodica: nessuna data e nessuna query sul calendario.
            expect(response.body).toEqual({ ...dto, ...hoursSummary, nextBillingDate: null });
            expect(getNextRentalBillingDate).not.toHaveBeenCalled();
            expect(getContractById).toHaveBeenCalledWith(7, "Europe/Rome");
            // Il mese corrente è quello del laboratorio, nel formato YYYY-MM.
            expect(getContractHoursSummary).toHaveBeenCalledWith(
                7,
                expect.objectContaining({ key: "ready_20", includedHours: 20 }),
                expect.stringMatching(/^\d{4}-\d{2}$/)
            );
        });

        it("per il noleggio `hours` è null, lo storico è vuoto e le ore non si calcolano", async () => {
            vi.mocked(getContractById).mockResolvedValue([rentalRow] as never);

            const response = await request(buildApp()).get("/api/contracts/8");

            expect(response.body).toMatchObject({ hours: null, monthlyHours: [] });
            expect(getContractHoursSummary).not.toHaveBeenCalled();
        });

        it("per il noleggio attivo espone la prossima data di fatturazione", async () => {
            vi.mocked(getContractById).mockResolvedValue([rentalRow] as never);
            vi.mocked(getNextRentalBillingDate).mockResolvedValue("2027-01-01");

            const response = await request(buildApp()).get("/api/contracts/8");

            expect(response.body.nextBillingDate).toBe("2027-01-01");
            expect(getNextRentalBillingDate).toHaveBeenCalledWith(8, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
        });

        it("il noleggio senza altre scadenze ha la prossima fatturazione nulla", async () => {
            vi.mocked(getContractById).mockResolvedValue([rentalRow] as never);
            vi.mocked(getNextRentalBillingDate).mockResolvedValue(null);

            const response = await request(buildApp()).get("/api/contracts/8");

            expect(response.body.nextBillingDate).toBeNull();
        });

        it.each(["draft", "expired", "cancelled"])(
            "il noleggio %s non ha una prossima fatturazione",
            async (effectiveStatus) => {
                vi.mocked(getContractById).mockResolvedValue([{ ...rentalRow, effectiveStatus }] as never);

                const response = await request(buildApp()).get("/api/contracts/8");

                expect(response.body.nextBillingDate).toBeNull();
                expect(getNextRentalBillingDate).not.toHaveBeenCalled();
            }
        );

        it("la lista porta le ore con una sola query aggregata, senza il riepilogo per contratto", async () => {
            const firewallRow = { ...flatRow, id: 9, package: "firewall", includedHours: null, priceCents: 90000 };
            const remoteRow = { ...flatRow, id: 10, package: "remote_20" };
            vi.mocked(listContracts).mockResolvedValue([flatRow, rentalRow, firewallRow, remoteRow] as never);
            vi.mocked(sumContractSeconds).mockResolvedValue([
                // 7: 1,5 h di remoto + 0,5 h in laboratorio (entrambi coperti dal pacchetto pieno)
                { contractId: 7, type: "remote", monthSeconds: 0, totalSeconds: 5400 },
                { contractId: 7, type: "lab", monthSeconds: 0, totalSeconds: 1800 },
                { contractId: 9, type: "lab", monthSeconds: 0, totalSeconds: 7200 },
                // 10: il pacchetto remoto non consuma gli interventi in laboratorio
                { contractId: 10, type: "remote", monthSeconds: 0, totalSeconds: 3600 },
                { contractId: 10, type: "lab", monthSeconds: 0, totalSeconds: 7200 },
            ] as never);

            const response = await request(buildApp()).get("/api/contracts");
            const hoursOf = (id: number) => response.body.find((row: { id: number }) => row.id === id).hours;

            expect(hoursOf(7)).toMatchObject({ period: "contract", month: null, usedHours: 2, includedHours: 20 });
            expect(hoursOf(7).remainingHours).toBe(18);
            expect(hoursOf(8)).toBeNull();
            expect(hoursOf(9)).toMatchObject({ usedHours: 2, includedHours: null, remainingHours: null });
            expect(hoursOf(10)).toMatchObject({ usedHours: 1, includedHours: 20 });
            expect(sumContractSeconds).toHaveBeenCalledTimes(1);
            expect(sumContractSeconds).toHaveBeenCalledWith([7, 9, 10], expect.stringMatching(/^\d{4}-\d{2}$/));
            expect(getContractHoursSummary).not.toHaveBeenCalled();
        });

        it("la lista di soli noleggi non interroga gli interventi", async () => {
            vi.mocked(listContracts).mockResolvedValue([rentalRow] as never);

            const response = await request(buildApp()).get("/api/contracts");

            expect(response.body[0].hours).toBeNull();
            expect(sumContractSeconds).not.toHaveBeenCalled();
        });

        it("per il noleggio `assistance` è null", async () => {
            vi.mocked(getContractById).mockResolvedValue([rentalRow] as never);

            const response = await request(buildApp()).get("/api/contracts/8");

            expect(response.body.assistance).toBeNull();
            expect(response.body).not.toHaveProperty("package");
        });

        it("un Supporto ha periodo `contract`, priorità e prezzo unico nel DTO", async () => {
            vi.mocked(getContractById).mockResolvedValue([supportRow] as never);
            vi.mocked(getContractHoursSummary).mockResolvedValue({
                hours: { period: "contract", month: null, usedHours: 10, includedHours: 80, remainingHours: 70 },
                monthlyHours: [],
            } as never);

            const response = await request(buildApp()).get("/api/contracts/7");

            expect(response.body.assistance).toMatchObject({
                package: "support_base",
                name: "Supporto Base",
                includedHours: 80,
                priceCents: 160000,
                period: "contract",
                priority: 2,
            });
            expect(response.body.hours).toMatchObject({ period: "contract", month: null });
            expect(getContractHoursSummary).toHaveBeenCalledWith(
                7,
                expect.objectContaining({ key: "support_base", includedHours: 80 }),
                expect.stringMatching(/^\d{4}-\d{2}$/)
            );
        });

        it("un firewall ha ore illimitate nel DTO: assistance non è null anche con includedHours null", async () => {
            vi.mocked(getContractById).mockResolvedValue([
                { ...supportRow, package: "firewall", includedHours: null, priceCents: 15000 },
            ] as never);
            vi.mocked(getContractHoursSummary).mockResolvedValue({
                hours: { period: "contract", month: null, usedHours: 5, includedHours: null, remainingHours: null },
                monthlyHours: [],
            } as never);

            const response = await request(buildApp()).get("/api/contracts/7");

            expect(response.body.assistance).toMatchObject({
                package: "firewall",
                name: "Assistenza Firewall",
                includedHours: null,
                priceCents: 15000,
                period: "contract",
            });
            expect(response.body.hours).toMatchObject({ includedHours: null, remainingHours: null });
            expect(getContractHoursSummary).toHaveBeenCalledWith(
                7,
                expect.objectContaining({ key: "firewall", includedHours: null }),
                expect.stringMatching(/^\d{4}-\d{2}$/)
            );
        });

        it("il listino dei pacchetti, nell'ordine, senza i tipi di intervento", async () => {
            const response = await request(buildApp()).get("/api/contracts/packages");

            expect(response.status).toBe(200);
            expect(response.body.map((entry: { key: string }) => entry.key)).toEqual([
                "remote_20",
                "remote_40",
                "ready_20",
                "ready_40",
                "ready_60",
                "support_base",
                "support_plus",
                "firewall",
            ]);
            expect(response.body[0]).toEqual({
                key: "remote_20",
                name: "Assistenza Remota Pack 20",
                includedHours: 20,
                priceCents: 40000,
                // Dal 2026-12-03 anche Remota e Ready valgono per tutto il contratto (un anno).
                period: "contract",
                priority: 4,
                typology: "Teleassistenza, solo software",
            });
            expect(response.body[4]).toMatchObject({ key: "ready_60", includedHours: 60, priceCents: 123000 });
            expect(response.body[6]).toMatchObject({
                key: "support_plus",
                includedHours: 150,
                priceCents: 250000,
                period: "contract",
                priority: 1,
            });
            // Il firewall non ha ore: `null` = illimitate.
            expect(response.body[7]).toEqual({
                key: "firewall",
                name: "Assistenza Firewall",
                includedHours: null,
                priceCents: 15000,
                period: "contract",
                priority: 2,
                typology: "Assistenza firewall: teleassistenza, on site e in laboratorio",
            });
            // Non è letto come l'id di un contratto.
            expect(getContractById).not.toHaveBeenCalled();
        });

        it("risponde 404 se il contratto non esiste", async () => {
            vi.mocked(getContractById).mockResolvedValue([] as never);

            const response = await request(buildApp()).get("/api/contracts/999");

            expect(response.status).toBe(404);
            expect(response.body.message).toBe("Contratto non trovato");
        });

        it("lista paginata: filtri passati alla query, righe trasformate", async () => {
            vi.mocked(listContracts).mockResolvedValue({ items: [flatRow], totalItems: 1 } as never);

            const response = await request(buildApp()).get(
                "/api/contracts?page=1&pageSize=10&search=nas&sortBy=endDate&sortOrder=asc&type=assistance&status=expired&customerId=3&providerId=2"
            );

            expect(response.status).toBe(200);
            expect(response.body).toEqual({
                items: [
                    {
                        ...dto,
                        hours: { period: "contract", month: null, usedHours: 0, includedHours: 20, remainingHours: 20 },
                    },
                ],
                totalItems: 1,
                page: 1,
                pageSize: 10,
                totalPages: 1,
            });
            expect(listContracts).toHaveBeenCalledWith({
                page: 1,
                pageSize: 10,
                search: "nas",
                sortBy: "endDate",
                sortOrder: "asc",
                type: "assistance",
                status: "expired",
                customerId: 3,
                providerId: 2,
                timeZone: "Europe/Rome",
            });
        });

        it("senza filtri usa type e status `all`", async () => {
            vi.mocked(listContracts).mockResolvedValue({ items: [], totalItems: 0 } as never);

            await request(buildApp()).get("/api/contracts?page=1&pageSize=10");

            expect(listContracts).toHaveBeenCalledWith(expect.objectContaining({ type: "all", status: "all" }));
        });

        it.each(["sortBy=nome", "status=scaduto", "type=altro", "customerId=0"])("rifiuta %s", async (query) => {
            const response = await request(buildApp()).get(`/api/contracts?${query}`);

            expect(response.status).toBe(400);
            expect(listContracts).not.toHaveBeenCalled();
        });
    });

    describe("stampa", () => {
        const customerRow = {
            phoneNumber: "333123456",
            phoneNumberSecondary: null,
            email: " mario@rossi.it ",
            city: "Torino",
        };
        const providerRow = {
            providerName: "Acme Srl",
            firstName: "Luca",
            lastName: "Neri",
            email: "info@acme.it",
            phoneNumber: "011222333",
            logoDataUrl: "data:image/png;base64,AAA=",
        };
        const pdfBuffer = Buffer.from("%PDF-finto");

        beforeEach(() => {
            vi.mocked(getCustomerById).mockResolvedValue([customerRow] as never);
            vi.mocked(getProviderById).mockResolvedValue([providerRow] as never);
            vi.mocked(getLabConfig).mockResolvedValue({
                labName: "Laboratorio Rossi",
                labEmail: "info@rossi.it",
                labAddress: "Via Roma 1",
                labPhone: "0123456789",
                timeZone: "Europe/Rome",
            });
            vi.mocked(createContractPdfBuffer).mockResolvedValue(pdfBuffer);
        });

        const printedData = () => vi.mocked(createContractPdfBuffer).mock.calls[0][0];

        it("risponde 404 se il contratto non esiste", async () => {
            vi.mocked(getContractById).mockResolvedValue([] as never);

            const response = await request(buildApp()).get("/api/contracts/99/print");

            expect(response.status).toBe(404);
            expect(response.body).toEqual({ message: "Contratto non trovato" });
            expect(createContractPdfBuffer).not.toHaveBeenCalled();
        });

        it("stampa il contratto di assistenza attivo con il riepilogo ore", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);

            const response = await request(buildApp()).get("/api/contracts/7/print");

            expect(response.status).toBe(200);
            expect(response.headers["content-type"]).toBe("application/pdf");
            expect(response.headers["content-disposition"]).toBe("inline; filename=contratto-7.pdf");
            expect(getContractById).toHaveBeenCalledWith(7, "Europe/Rome");
            expect(getCustomerById).toHaveBeenCalledWith(3);
            expect(getProviderById).toHaveBeenCalledWith(2);
            expect(getContractHoursSummary).toHaveBeenCalledWith(
                7,
                expect.objectContaining({ key: "ready_20", includedHours: 20 }),
                expect.stringMatching(/^\d{4}-\d{2}$/)
            );

            expect(printedData()).toMatchObject({
                id: 7,
                kind: "contract",
                status: "active",
                providerLogoDataUrl: "data:image/png;base64,AAA=",
                billingLabel: null,
                customerName: "Mario Rossi",
                customerPhone: "333123456",
                customerEmail: "mario@rossi.it",
                customerCity: "Torino",
                providerName: "Acme Srl",
                providerContact: "Luca Neri",
                providerEmail: "info@acme.it",
                providerPhone: "011222333",
                type: "assistance",
                devices: [],
                termLabel: "12 mesi",
                startDateLabel: "1 ott 2026",
                endDateLabel: "1 ott 2027",
                note: null,
                assistance: {
                    period: "contract",
                    packageName: "Pronti Via 20",
                    includedHoursLabel: "20 ore in 12 mesi",
                    priceLabel: "500,00 € + IVA",
                    priorityLabel: "3",
                    typology: "Teleassistenza, on site e in laboratorio: hardware, software, formazione",
                    coveredInterventionTypes: [
                        "Intervento da remoto",
                        "Intervento in sede",
                        "Intervento in laboratorio",
                    ],
                },
                // Ore sull'intero contratto: niente percentuale del mese, il totale cumulato.
                monthlyHours: [
                    {
                        monthLabel: "ottobre 2026",
                        usedHoursLabel: "12,5 h",
                        usageLabel: null,
                        cumulativeLabel: "15,5 h",
                    },
                    { monthLabel: "settembre 2026", usedHoursLabel: "3 h", usageLabel: null, cumulativeLabel: "3 h" },
                ],
            });
        });

        it("un Supporto si stampa con ore in 12 mesi, prezzo unico e totale cumulato", async () => {
            vi.mocked(getContractById).mockResolvedValue([
                { ...supportRow, package: "support_plus", includedHours: 150, priceCents: 250000 },
            ] as never);

            await request(buildApp()).get("/api/contracts/7/print");

            expect(printedData()).toMatchObject({
                assistance: {
                    period: "contract",
                    packageName: "Supporto Plus",
                    includedHoursLabel: "150 ore in 12 mesi",
                    priceLabel: "2.500,00 € + IVA",
                    priorityLabel: "1 (massima)",
                },
                // Dal mese più recente; il totale di un mese comprende quelli prima.
                monthlyHours: [
                    {
                        monthLabel: "ottobre 2026",
                        usedHoursLabel: "12,5 h",
                        usageLabel: null,
                        cumulativeLabel: "15,5 h",
                    },
                    { monthLabel: "settembre 2026", usedHoursLabel: "3 h", usageLabel: null, cumulativeLabel: "3 h" },
                ],
            });
        });

        it("una bozza è un preventivo, senza riepilogo ore", async () => {
            vi.mocked(getContractById).mockResolvedValue([
                { ...flatRow, status: "draft", effectiveStatus: "draft" },
            ] as never);

            const response = await request(buildApp()).get("/api/contracts/7/print");

            expect(response.status).toBe(200);
            expect(response.headers["content-disposition"]).toBe("inline; filename=preventivo-7.pdf");
            expect(printedData()).toMatchObject({ kind: "quote", status: "draft", monthlyHours: [] });
        });

        it("il noleggio non ha assistenza e non calcola le ore", async () => {
            vi.mocked(getContractById).mockResolvedValue([rentalRow] as never);

            const response = await request(buildApp()).get("/api/contracts/8/print");

            expect(response.status).toBe(200);
            expect(getContractHoursSummary).not.toHaveBeenCalled();
            expect(printedData()).toMatchObject({
                type: "rental",
                billingLabel: "ogni 3 mesi",
                assistance: null,
                monthlyHours: [],
            });
        });

        it("senza ore registrate il riepilogo è omesso", async () => {
            vi.mocked(getContractById).mockResolvedValue([supportRow] as never);
            vi.mocked(getContractHoursSummary).mockResolvedValue({
                hours: {},
                monthlyHours: [{ month: "2026-10", usedHours: 0 }],
            } as never);

            await request(buildApp()).get("/api/contracts/7/print");

            expect(printedData()).toMatchObject({
                assistance: { includedHoursLabel: "80 ore in 12 mesi" },
                monthlyHours: [],
            });
        });

        it("un contratto annullato si stampa come contratto", async () => {
            vi.mocked(getContractById).mockResolvedValue([
                { ...flatRow, status: "cancelled", effectiveStatus: "cancelled" },
            ] as never);

            await request(buildApp()).get("/api/contracts/7/print");

            expect(printedData()).toMatchObject({ kind: "contract", status: "cancelled" });
        });
    });

    describe("creazione", () => {
        it("crea un contratto di assistenza con la sua riga e risponde 201", async () => {
            vi.mocked(createContract).mockResolvedValue({ id: 7 } as never);
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);

            const response = await request(buildApp()).post("/api/contracts").send(assistanceBody);

            expect(response.status).toBe(201);
            expect(response.body).toEqual(dto);
            expect(createContract).toHaveBeenCalledWith(
                {
                    type: "assistance",
                    termMonths: 12,
                    startDate: "2026-10-01",
                    customerId: 3,
                    providerId: 2,
                },
                // Ore e prezzo li copia il server dal listino: il corpo ha solo la chiave.
                { package: "ready_20", includedHours: 20, priceCents: 50000, ...noCustom },
                // Senza `deviceIds` nel corpo: nessun dispositivo.
                undefined
            );
        });

        it("crea un firewall con lo snapshot del listino: ore null (illimitate) e 150 euro", async () => {
            vi.mocked(createContract).mockResolvedValue({ id: 7 } as never);
            vi.mocked(getContractById).mockResolvedValue([
                { ...supportRow, package: "firewall", includedHours: null, priceCents: 15000 },
            ] as never);

            const response = await request(buildApp())
                .post("/api/contracts")
                .send({ ...assistanceBody, assistance: { package: "firewall" } });

            expect(response.status).toBe(201);
            expect(createContract).toHaveBeenCalledWith(
                expect.anything(),
                { package: "firewall", includedHours: null, priceCents: 15000, ...noCustom },
                undefined
            );
        });

        describe("pacchetto personalizzato (card 95)", () => {
            const custom = {
                includedHours: 30,
                priceCents: 90000,
                priority: 2,
                typology: "Solo laboratorio",
                coveredInterventionTypes: ["lab"],
            };
            const customRow = {
                ...flatRow,
                termMonths: 6,
                package: "custom",
                includedHours: 30,
                priceCents: 90000,
                customPriority: 2,
                customTypology: "Solo laboratorio",
                customCoveredTypes: ["lab"],
            };

            it("crea un personalizzato con i suoi dati e una durata libera", async () => {
                vi.mocked(createContract).mockResolvedValue({ id: 7 } as never);
                vi.mocked(getContractById).mockResolvedValue([customRow] as never);

                const response = await request(buildApp())
                    .post("/api/contracts")
                    .send({ ...assistanceBody, termMonths: 6, assistance: { package: "custom", custom } });

                expect(response.status).toBe(201);
                expect(createContract).toHaveBeenCalledWith(
                    expect.objectContaining({ termMonths: 6 }),
                    {
                        package: "custom",
                        includedHours: 30,
                        priceCents: 90000,
                        customPriority: 2,
                        customTypology: "Solo laboratorio",
                        customCoveredTypes: ["lab"],
                    },
                    undefined
                );
                expect(response.body.assistance).toEqual({
                    package: "custom",
                    name: "Personalizzato",
                    includedHours: 30,
                    priceCents: 90000,
                    period: "contract",
                    priority: 2,
                    typology: "Solo laboratorio",
                    coveredInterventionTypes: ["lab"],
                });
            });

            it("ore illimitate: includedHours null", async () => {
                vi.mocked(createContract).mockResolvedValue({ id: 7 } as never);
                vi.mocked(getContractById).mockResolvedValue([{ ...customRow, includedHours: null }] as never);

                const response = await request(buildApp())
                    .post("/api/contracts")
                    .send({
                        ...assistanceBody,
                        assistance: { package: "custom", custom: { ...custom, includedHours: null } },
                    });

                expect(response.status).toBe(201);
                expect(createContract).toHaveBeenCalledWith(
                    expect.anything(),
                    expect.objectContaining({ package: "custom", includedHours: null }),
                    undefined
                );
            });

            it("rifiuta un personalizzato senza i suoi dati, o senza tipi coperti", async () => {
                const missing = await request(buildApp())
                    .post("/api/contracts")
                    .send({ ...assistanceBody, assistance: { package: "custom" } });
                const noTypes = await request(buildApp())
                    .post("/api/contracts")
                    .send({
                        ...assistanceBody,
                        assistance: { package: "custom", custom: { ...custom, coveredInterventionTypes: [] } },
                    });

                expect(missing.status).toBe(400);
                expect(missing.body.message).toBe("Indica i dati del pacchetto personalizzato");
                expect(noTypes.status).toBe(400);
                expect(createContract).not.toHaveBeenCalled();
            });

            it("rifiuta dati personalizzati su un pacchetto del listino", async () => {
                const response = await request(buildApp())
                    .post("/api/contracts")
                    .send({ ...assistanceBody, assistance: { package: "ready_20", custom } });

                expect(response.status).toBe(400);
                expect(createContract).not.toHaveBeenCalled();
            });

            it("in modifica i dati si riscrivono e gli avvisi si azzerano; la durata resta libera", async () => {
                vi.mocked(getContractById).mockResolvedValue([customRow] as never);
                vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

                const response = await request(buildApp())
                    .put("/api/contracts/7")
                    .send({
                        termMonths: 9,
                        assistance: { package: "custom", custom: { ...custom, includedHours: 40 } },
                    });

                expect(response.status).toBe(200);
                expect(updateContractById).toHaveBeenCalledWith(
                    7,
                    { termMonths: 9 },
                    expect.objectContaining({ package: "custom", includedHours: 40 }),
                    undefined
                );
                expect(resetAssistanceAlerts).toHaveBeenCalled();
            });

            it.each([
                ["la nota", {}, false],
                ["il prezzo", { priceCents: 95000 }, false],
                ["l'ordine dei tipi coperti", { coveredInterventionTypes: ["remote", "lab"] }, false],
                ["i tipi coperti", { coveredInterventionTypes: ["lab"] }, true],
                ["le ore", { includedHours: 40 }, true],
                ["le ore, ora illimitate", { includedHours: null }, true],
            ])("cambiando %s gli avvisi si azzerano solo se servono", async (_, changes, expected) => {
                const row = { ...customRow, customCoveredTypes: ["lab", "remote"] };
                vi.mocked(getContractById).mockResolvedValue([row] as never);
                vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

                const response = await request(buildApp())
                    .put("/api/contracts/7")
                    .send({
                        note: "corretta",
                        assistance: {
                            package: "custom",
                            custom: { ...custom, coveredInterventionTypes: ["lab", "remote"], ...changes },
                        },
                    });

                expect(response.status).toBe(200);
                expect(resetAssistanceAlerts).toHaveBeenCalledTimes(expected ? 1 : 0);
            });

            it("passando dal personalizzato al listino i dati personalizzati si svuotano", async () => {
                vi.mocked(getContractById).mockResolvedValue([{ ...customRow, termMonths: 12 }] as never);
                vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

                const response = await request(buildApp())
                    .put("/api/contracts/7")
                    .send({ assistance: { package: "ready_40" } });

                expect(response.status).toBe(200);
                expect(updateContractById).toHaveBeenCalledWith(
                    7,
                    {},
                    { package: "ready_40", includedHours: 40, priceCents: 90000, ...noCustom },
                    undefined
                );
            });
        });

        it("crea un Supporto di 12 mesi con lo snapshot del listino", async () => {
            vi.mocked(createContract).mockResolvedValue({ id: 7 } as never);
            vi.mocked(getContractById).mockResolvedValue([supportRow] as never);

            const response = await request(buildApp())
                .post("/api/contracts")
                .send({ ...assistanceBody, assistance: { package: "support_base" } });

            expect(response.status).toBe(201);
            expect(createContract).toHaveBeenCalledWith(
                expect.anything(),
                { package: "support_base", includedHours: 80, priceCents: 160000, ...noCustom },
                undefined
            );
        });

        it.each(["remote_20", "ready_60", "support_base", "support_plus", "firewall"])(
            "un %s con durata diversa da 12 mesi è rifiutato",
            async (key) => {
                const response = await request(buildApp())
                    .post("/api/contracts")
                    .send({ ...assistanceBody, termMonths: 24, assistance: { package: key } });

                expect(response.status).toBe(400);
                expect(response.body).toEqual({
                    message: "Il pacchetto di assistenza dura sempre 12 mesi",
                    field: "termMonths",
                });
                expect(createContract).not.toHaveBeenCalled();
            }
        );

        it("crea un noleggio senza dati di assistenza", async () => {
            vi.mocked(createContract).mockResolvedValue({ id: 8 } as never);
            vi.mocked(getContractById).mockResolvedValue([rentalRow] as never);
            const { assistance: _assistance, ...rentalBody } = { ...assistanceBody, type: "rental", billingMonths: 3 };

            const response = await request(buildApp()).post("/api/contracts").send(rentalBody);

            expect(response.status).toBe(201);
            expect(createContract).toHaveBeenCalledWith(
                expect.objectContaining({ type: "rental", billingMonths: 3 }),
                undefined,
                undefined
            );
        });

        it("rifiuta un noleggio senza periodo di fatturazione", async () => {
            const { assistance: _assistance, ...rentalBody } = { ...assistanceBody, type: "rental" };

            const response = await request(buildApp()).post("/api/contracts").send(rentalBody);

            expect(response.status).toBe(400);
            expect(response.body.message).toBe("Il periodo di fatturazione è obbligatorio per un noleggio");
            expect(createContract).not.toHaveBeenCalled();
        });

        it("rifiuta un'assistenza senza i suoi dati", async () => {
            const { assistance: _assistance, ...body } = assistanceBody;

            const response = await request(buildApp()).post("/api/contracts").send(body);

            expect(response.status).toBe(400);
            expect(response.body.message).toBe("I dati di assistenza sono obbligatori per un contratto di assistenza");
            expect(createContract).not.toHaveBeenCalled();
        });

        it("rifiuta un noleggio con dati di assistenza", async () => {
            const response = await request(buildApp())
                .post("/api/contracts")
                .send({ ...assistanceBody, type: "rental", billingMonths: 3 });

            expect(response.status).toBe(400);
            expect(response.body.message).toBe("Solo un contratto di assistenza ha dati di assistenza");
            expect(createContract).not.toHaveBeenCalled();
        });

        it.each([
            ["un pacchetto inesistente", { package: "full_time" }],
            ["un vecchio tipo", { assistanceType: "remote" }],
            ["le ore nel corpo", { package: "ready_20", includedHours: 20 }],
            ["il prezzo nel corpo", { package: "ready_20", priceCents: 1 }],
            ["nessun pacchetto", {}],
        ])("rifiuta %s", async (_label, assistance) => {
            const response = await request(buildApp())
                .post("/api/contracts")
                .send({ ...assistanceBody, assistance });

            expect(response.status).toBe(400);
            expect(createContract).not.toHaveBeenCalled();
        });

        it.each([
            ["una data inesistente", { startDate: "2026-02-31" }],
            ["una durata a zero mesi", { termMonths: 0 }],
            ["una durata oltre i 120 mesi", { termMonths: 121 }],
            ["una durata non intera", { termMonths: 1.5 }],
            ["un periodo di fatturazione su un'assistenza", { billingMonths: 3 }],
            ["lo stato scaduto", { status: "expired" }],
            ["il vecchio campo dispositivo", { device: "Server NAS" }],
            ["un dispositivo indicato due volte", { deviceIds: [5, 5] }],
            ["un id di dispositivo non valido", { deviceIds: [0] }],
            ["un campo sconosciuto", { price: 1 }],
        ])("rifiuta %s", async (_label, override) => {
            const response = await request(buildApp())
                .post("/api/contracts")
                .send({ ...assistanceBody, ...override });

            expect(response.status).toBe(400);
            expect(createContract).not.toHaveBeenCalled();
        });
    });

    describe("modifica", () => {
        it("aggiorna i campi del contratto senza toccare l'assistenza", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ status: "cancelled", note: "Disdetto" });

            expect(response.status).toBe(200);
            expect(updateContractById).toHaveBeenCalledWith(
                7,
                { status: "cancelled", note: "Disdetto" },
                undefined,
                undefined
            );
            // Il pacchetto non è cambiato: nessun motivo di azzerare gli avvisi.
            expect(resetAssistanceAlerts).not.toHaveBeenCalled();
        });

        it("cambiando il pacchetto copia ore e prezzo dal listino e azzera gli avvisi", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ assistance: { package: "ready_40" } });

            expect(response.status).toBe(200);
            expect(updateContractById).toHaveBeenCalledWith(
                7,
                {},
                { package: "ready_40", includedHours: 40, priceCents: 90000, ...noCustom },
                undefined
            );
            expect(resetAssistanceAlerts).toHaveBeenCalledWith(7, expect.stringMatching(/^\d{4}-\d{2}$/));
        });

        it("lo stesso pacchetto ripetuto non riscrive ore e prezzo e non azzera gli avvisi", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ assistance: { package: "ready_20" }, note: "x" });

            expect(response.status).toBe(200);
            expect(updateContractById).toHaveBeenCalledWith(7, { note: "x" }, undefined, undefined);
            expect(resetAssistanceAlerts).not.toHaveBeenCalled();
        });

        it("passare a Supporto con durata 12 mesi nel corpo è accettato e fa lo snapshot", async () => {
            vi.mocked(getContractById).mockResolvedValue([{ ...flatRow, termMonths: 6 }] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ termMonths: 12, assistance: { package: "support_plus" } });

            expect(response.status).toBe(200);
            expect(updateContractById).toHaveBeenCalledWith(
                7,
                { termMonths: 12 },
                { package: "support_plus", includedHours: 150, priceCents: 250000, ...noCustom },
                undefined
            );
        });

        it("passare a Supporto con la durata salvata diversa da 12 mesi è rifiutato", async () => {
            vi.mocked(getContractById).mockResolvedValue([{ ...flatRow, termMonths: 6 }] as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ assistance: { package: "support_base" } });

            expect(response.status).toBe(400);
            expect(response.body).toEqual({
                message: "Il pacchetto di assistenza dura sempre 12 mesi",
                field: "termMonths",
            });
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("cambiare solo la durata di un contratto Supporto è rifiutato, 12 mesi invece va bene", async () => {
            vi.mocked(getContractById).mockResolvedValue([supportRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

            const refused = await request(buildApp()).put("/api/contracts/7").send({ termMonths: 6 });

            expect(refused.status).toBe(400);
            expect(refused.body).toEqual({
                message: "Il pacchetto di assistenza dura sempre 12 mesi",
                field: "termMonths",
            });
            expect(updateContractById).not.toHaveBeenCalled();

            const accepted = await request(buildApp()).put("/api/contracts/7").send({ termMonths: 12 });

            expect(accepted.status).toBe(200);
        });

        it("spostare la data di inizio di un Supporto azzera gli avvisi (la loro chiave è quella data)", async () => {
            vi.mocked(getContractById).mockResolvedValue([supportRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

            await request(buildApp()).put("/api/contracts/7").send({ startDate: "2026-11-01" });

            expect(resetAssistanceAlerts).toHaveBeenCalledWith(7, expect.stringMatching(/^\d{4}-\d{2}$/));
        });

        it("passare da Supporto a Remota tiene i 12 mesi: un'altra durata è rifiutata", async () => {
            vi.mocked(getContractById).mockResolvedValue([supportRow] as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ termMonths: 6, assistance: { package: "remote_20" } });

            expect(response.status).toBe(400);
            expect(response.body.field).toBe("termMonths");
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("accetta il tipo se è lo stesso, e non lo riscrive", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ type: "assistance", note: "Nota" });

            expect(response.status).toBe(200);
            expect(updateContractById).toHaveBeenCalledWith(7, { note: "Nota" }, undefined, undefined);
        });

        it("rifiuta di cambiare il cliente se ci sono interventi collegati, con un messaggio sulla modifica", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(hasLinkedInterventions).mockResolvedValue(true);

            const response = await request(buildApp()).put("/api/contracts/7").send({ customerId: 4 });

            expect(response.status).toBe(400);
            expect(response.body).toEqual({
                message: "Il cliente non si può cambiare: il contratto ha interventi collegati",
                field: "customerId",
            });
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("cambia il cliente se non ci sono interventi, e non controlla se il cliente è lo stesso", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);
            vi.mocked(hasLinkedInterventions).mockResolvedValue(false);

            expect((await request(buildApp()).put("/api/contracts/7").send({ customerId: 4 })).status).toBe(200);
            expect(updateContractById).toHaveBeenCalledWith(7, { customerId: 4 }, undefined, undefined);

            vi.mocked(hasLinkedInterventions).mockClear();
            // Lo stesso cliente non è un cambio: niente query in più.
            expect((await request(buildApp()).put("/api/contracts/7").send({ customerId: 3 })).status).toBe(200);
            expect(hasLinkedInterventions).not.toHaveBeenCalled();
        });

        it("rifiuta di cambiare il tipo", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);

            const response = await request(buildApp()).put("/api/contracts/7").send({ type: "rental" });

            expect(response.status).toBe(400);
            expect(response.body.message).toBe("Il tipo di contratto non si può cambiare");
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("rifiuta i dati di assistenza su un noleggio", async () => {
            vi.mocked(getContractById).mockResolvedValue([rentalRow] as never);

            const response = await request(buildApp())
                .put("/api/contracts/8")
                .send({ assistance: { package: "ready_20" } });

            expect(response.status).toBe(400);
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("rifiuta ore o prezzo nel corpo: li decide il listino", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ assistance: { package: "ready_40", includedHours: 5 } });

            expect(response.status).toBe(400);
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("rifiuta il periodo di fatturazione su un'assistenza", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);

            const response = await request(buildApp()).put("/api/contracts/7").send({ billingMonths: 3 });

            expect(response.status).toBe(400);
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("rifiuta un update senza campi e risponde 404 su un contratto mancante", async () => {
            expect((await request(buildApp()).put("/api/contracts/7").send({})).status).toBe(400);

            vi.mocked(getContractById).mockResolvedValue([] as never);

            expect((await request(buildApp()).put("/api/contracts/9").send({ note: "x" })).status).toBe(404);
        });
    });

    describe("dispositivi", () => {
        const nas = { id: 5, type: "server", name: "NAS ufficio", serialNumber: "SN-1", model: null };
        const firewall = { id: 6, type: "firewall", name: "Firewall", serialNumber: "SN-2", model: "Fortigate" };

        it("il dettaglio e la lista riportano i dispositivi collegati, la lista con una query sola", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(listContracts).mockResolvedValue([flatRow, { ...flatRow, id: 9 }] as never);
            vi.mocked(listDevicesOfContracts).mockResolvedValue(new Map([[7, [nas, firewall]]]) as never);

            const detail = await request(buildApp()).get("/api/contracts/7");
            const list = await request(buildApp()).get("/api/contracts");

            expect(detail.body.devices).toEqual([nas, firewall]);
            expect(list.body[0].devices).toEqual([nas, firewall]);
            expect(list.body[1].devices).toEqual([]);
            expect(listDevicesOfContracts).toHaveBeenLastCalledWith([7, 9]);
        });

        it("la stampa elenca i dispositivi come `Nome – Tipo – S/N xxx`", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(getCustomerById).mockResolvedValue([
                { id: 3, phoneNumber: "1", email: null, city: null },
            ] as never);
            vi.mocked(getProviderById).mockResolvedValue([
                { id: 2, providerName: "Acme", email: "a@a.it", phoneNumber: "2", logoDataUrl: null },
            ] as never);
            vi.mocked(createContractPdfBuffer).mockResolvedValue(Buffer.from("pdf"));
            vi.mocked(listDevicesOfContracts).mockResolvedValue(new Map([[7, [nas, firewall]]]) as never);

            await request(buildApp()).get("/api/contracts/7/print");

            expect(vi.mocked(createContractPdfBuffer).mock.calls[0][0].devices).toEqual([
                "NAS ufficio – Server – S/N SN-1",
                "Firewall – Firewall – S/N SN-2",
            ]);
        });

        it("crea il contratto con i dispositivi del cliente", async () => {
            vi.mocked(createContract).mockResolvedValue({ id: 7 } as never);
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(findCustomerDeviceIdsOfCustomer).mockResolvedValue([5, 6]);

            const response = await request(buildApp())
                .post("/api/contracts")
                .send({ ...assistanceBody, deviceIds: [5, 6] });

            expect(response.status).toBe(201);
            expect(findCustomerDeviceIdsOfCustomer).toHaveBeenCalledWith(3, [5, 6]);
            expect(createContract).toHaveBeenCalledWith(expect.anything(), expect.anything(), [5, 6]);
        });

        it("rifiuta alla creazione un dispositivo di un altro cliente (o inesistente)", async () => {
            vi.mocked(findCustomerDeviceIdsOfCustomer).mockResolvedValue([5]);

            const response = await request(buildApp())
                .post("/api/contracts")
                .send({ ...assistanceBody, deviceIds: [5, 99] });

            expect(response.status).toBe(400);
            expect(response.body).toEqual({
                message: "Uno o più dispositivi non esistono o non sono del cliente del contratto",
                field: "deviceIds",
            });
            expect(createContract).not.toHaveBeenCalled();
        });

        it("alla modifica l'elenco sostituisce quello di prima, e vuoto li toglie tutti", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);
            vi.mocked(findCustomerDeviceIdsOfCustomer).mockResolvedValue([6]);

            await request(buildApp())
                .put("/api/contracts/7")
                .send({ deviceIds: [6] });
            await request(buildApp()).put("/api/contracts/7").send({ deviceIds: [] });

            expect(findCustomerDeviceIdsOfCustomer).toHaveBeenCalledWith(3, [6]);
            expect(updateContractById).toHaveBeenNthCalledWith(1, 7, {}, undefined, [6]);
            expect(updateContractById).toHaveBeenNthCalledWith(2, 7, {}, undefined, []);
        });

        it("alla modifica rifiuta un dispositivo di un altro cliente", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(findCustomerDeviceIdsOfCustomer).mockResolvedValue([]);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ deviceIds: [42] });

            expect(response.status).toBe(400);
            expect(response.body.field).toBe("deviceIds");
            expect(updateContractById).not.toHaveBeenCalled();
        });

        it("cambiando cliente i dispositivi si controllano sul nuovo cliente", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(updateContractById).mockResolvedValue({ id: 7 } as never);
            vi.mocked(hasLinkedInterventions).mockResolvedValue(false);
            vi.mocked(findCustomerDeviceIdsOfCustomer).mockResolvedValue([8]);

            const response = await request(buildApp())
                .put("/api/contracts/7")
                .send({ customerId: 4, deviceIds: [8] });

            expect(response.status).toBe(200);
            expect(findCustomerDeviceIdsOfCustomer).toHaveBeenCalledWith(4, [8]);
        });

        it("cambiando cliente senza indicare i dispositivi nuovi è rifiutato se ne ha di collegati", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(hasLinkedInterventions).mockResolvedValue(false);
            vi.mocked(listDevicesOfContracts).mockResolvedValue(new Map([[7, [nas]]]) as never);

            const response = await request(buildApp()).put("/api/contracts/7").send({ customerId: 4 });

            expect(response.status).toBe(400);
            expect(response.body.field).toBe("customerId");
            expect(updateContractById).not.toHaveBeenCalled();
        });
    });

    describe("eliminazione", () => {
        it("elimina un contratto esistente e risponde 404 su uno mancante", async () => {
            vi.mocked(deleteContractById).mockResolvedValueOnce([{ id: 7 }] as never);
            vi.mocked(deleteContractById).mockResolvedValueOnce([] as never);

            expect((await request(buildApp()).delete("/api/contracts/7")).status).toBe(200);
            expect(removeSignedContractFile).toHaveBeenCalledWith(7);
            expect((await request(buildApp()).delete("/api/contracts/7")).status).toBe(404);
            expect(removeSignedContractFile).toHaveBeenCalledTimes(1);
        });

        it("un contratto con interventi collegati risponde 400 con il messaggio italiano", async () => {
            vi.mocked(deleteContractById).mockRejectedValue(
                Object.assign(new Error('update or delete on table "contract" violates foreign key'), {
                    code: "23503",
                    constraint: "intervention_customer_contract_fk",
                })
            );

            const response = await request(buildApp()).delete("/api/contracts/7");

            expect(response.status).toBe(400);
            expect(response.body.message).toBe(
                "Impossibile eliminare il contratto: è ancora collegato a uno o più interventi."
            );
        });
    });

    describe("contratto firmato", () => {
        const pdfBytes = Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF");
        const signedRow = {
            contractId: 7,
            fileName: "firmato.pdf",
            sizeBytes: pdfBytes.length,
            uploadedAt: new Date("2026-11-12T09:00:00.000Z"),
        };

        it("il dettaglio riporta i dati del firmato, senza il file", async () => {
            vi.mocked(getContractById).mockResolvedValue([
                {
                    ...flatRow,
                    signedFileName: "firmato.pdf",
                    signedSizeBytes: 1234,
                    signedUploadedAt: "2026-11-12T09:00:00.000Z",
                },
            ] as never);
            vi.mocked(getContractHoursSummary).mockResolvedValue(hoursSummary as never);

            const response = await request(buildApp()).get("/api/contracts/7");

            expect(response.body.signedContract).toEqual({
                fileName: "firmato.pdf",
                sizeBytes: 1234,
                uploadedAt: "2026-11-12T09:00:00.000Z",
            });
            expect(response.body).not.toHaveProperty("signedFileName");
        });

        it("carica un PDF e risponde 201 con i suoi dati", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(saveSignedContract).mockResolvedValue({
                fileName: "Contratto firmato.pdf",
                sizeBytes: pdfBytes.length,
                uploadedAt: signedRow.uploadedAt,
            } as never);

            const response = await request(buildApp())
                .post("/api/contracts/7/signed-contract")
                .attach("file", pdfBytes, { filename: "Contratto firmato.pdf", contentType: "application/pdf" });

            expect(response.status).toBe(201);
            expect(stageSignedContractFile).toHaveBeenCalledWith(7, pdfBytes);
            expect(saveSignedContract).toHaveBeenCalledWith(7, "Contratto firmato.pdf", pdfBytes.length);
            expect(stagedFile.commit).toHaveBeenCalled();
            expect(stagedFile.discard).not.toHaveBeenCalled();
        });

        it("se la riga non si salva il file nuovo si butta e resta quello di prima", async () => {
            vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
            vi.mocked(saveSignedContract).mockRejectedValue(new Error("connessione persa"));

            const response = await request(buildApp())
                .post("/api/contracts/7/signed-contract")
                .attach("file", pdfBytes, { filename: "firmato.pdf", contentType: "application/pdf" });

            expect(response.status).toBe(500);
            expect(stagedFile.discard).toHaveBeenCalled();
            expect(stagedFile.commit).not.toHaveBeenCalled();
        });

        it("riconosce il PDF dai byte: un file che non lo è viene rifiutato anche se si dichiara PDF", async () => {
            const response = await request(buildApp())
                .post("/api/contracts/7/signed-contract")
                .attach("file", Buffer.from("non sono un pdf"), {
                    filename: "finto.pdf",
                    contentType: "application/pdf",
                });

            expect(response.status).toBe(400);
            expect(response.body.message).toBe("Il contratto firmato deve essere un file PDF");
            expect(stageSignedContractFile).not.toHaveBeenCalled();
            expect(saveSignedContract).not.toHaveBeenCalled();
        });

        it("senza file risponde 400", async () => {
            const response = await request(buildApp()).post("/api/contracts/7/signed-contract");

            expect(response.status).toBe(400);
            expect(response.body.message).toBe("Nessun file caricato");
        });

        it("su un contratto mancante risponde 404 senza salvare", async () => {
            vi.mocked(getContractById).mockResolvedValue([] as never);

            const response = await request(buildApp())
                .post("/api/contracts/9/signed-contract")
                .attach("file", pdfBytes, { filename: "firmato.pdf", contentType: "application/pdf" });

            expect(response.status).toBe(404);
            expect(saveSignedContract).not.toHaveBeenCalled();
        });

        it("un file oltre il limite risponde 413", async () => {
            const tooBig = Buffer.concat([pdfBytes, Buffer.alloc(15 * 1024 * 1024)]);

            const response = await request(buildApp())
                .post("/api/contracts/7/signed-contract")
                .attach("file", tooBig, { filename: "enorme.pdf", contentType: "application/pdf" });

            expect(response.status).toBe(413);
            expect(saveSignedContract).not.toHaveBeenCalled();
        });

        it("si scarica come PDF; senza firmato, o con il file sparito dal disco, risponde 404", async () => {
            vi.mocked(getSignedContract).mockResolvedValueOnce(signedRow as never);
            vi.mocked(readSignedContractFile).mockResolvedValueOnce(pdfBytes);
            vi.mocked(getSignedContract).mockResolvedValueOnce(undefined as never);
            vi.mocked(getSignedContract).mockResolvedValueOnce(signedRow as never);
            vi.mocked(readSignedContractFile).mockResolvedValueOnce(null);

            const found = await request(buildApp()).get("/api/contracts/7/signed-contract");
            const missing = await request(buildApp()).get("/api/contracts/7/signed-contract");
            const fileGone = await request(buildApp()).get("/api/contracts/7/signed-contract");

            expect(found.status).toBe(200);
            expect(found.headers["content-type"]).toBe("application/pdf");
            expect(found.headers["content-disposition"]).toBe("inline; filename=contratto-firmato-7.pdf");
            expect(Buffer.from(found.body).equals(pdfBytes)).toBe(true);
            expect(missing.status).toBe(404);
            expect(fileGone.status).toBe(404);
        });

        it("si elimina, e senza firmato risponde 404", async () => {
            vi.mocked(deleteSignedContract).mockResolvedValueOnce([{ contractId: 7 }] as never);
            vi.mocked(deleteSignedContract).mockResolvedValueOnce([] as never);

            expect((await request(buildApp()).delete("/api/contracts/7/signed-contract")).status).toBe(200);
            expect(removeSignedContractFile).toHaveBeenCalledWith(7);
            expect((await request(buildApp()).delete("/api/contracts/7/signed-contract")).status).toBe(404);
            expect(removeSignedContractFile).toHaveBeenCalledTimes(1);
        });

        describe("invio al cliente", () => {
            const labConfig = {
                labName: "Laboratorio EasyLab",
                labEmail: "info@easylab.it",
                labAddress: "Via Roma 1",
                labPhone: "011 1234567",
            };

            beforeEach(() => {
                resetEmailSendRateLimit();
                vi.mocked(getContractById).mockResolvedValue([flatRow] as never);
                vi.mocked(getCustomerById).mockResolvedValue([{ id: 3, email: " mario@example.com " }] as never);
                vi.mocked(getSignedContract).mockResolvedValue(signedRow as never);
                vi.mocked(readSignedContractFile).mockResolvedValue(pdfBytes);
                vi.mocked(getLabConfig).mockResolvedValue(labConfig as never);
                vi.mocked(loadPrintableLogo).mockResolvedValue(null as never);
                vi.mocked(sendEmail).mockResolvedValue(undefined as never);
            });

            it("invia il firmato al cliente, con l'allegato chiamato sulla data di inizio", async () => {
                const response = await request(buildApp()).post("/api/contracts/7/send-email");

                expect(response.status).toBe(200);
                expect(response.body.message).toBe("Contratto firmato inviato a mario@example.com");
                expect(sendEmail).toHaveBeenCalledWith(
                    expect.objectContaining({
                        to: "mario@example.com",
                        replyTo: "info@easylab.it",
                        subject: "Contratto di assistenza firmato - Laboratorio EasyLab",
                        attachments: [
                            {
                                filename: "contratto-firmato-2026-10-01.pdf",
                                content: pdfBytes,
                                contentType: "application/pdf",
                            },
                        ],
                    })
                );
            });

            it("nomina i dispositivi nel testo dell'email, e senza dispositivi non nomina nulla", async () => {
                vi.mocked(listDevicesOfContracts).mockResolvedValueOnce(
                    new Map([
                        [
                            7,
                            [
                                { id: 5, type: "server", name: "NAS ufficio", serialNumber: "SN-1", model: null },
                                { id: 6, type: "firewall", name: "Firewall", serialNumber: "SN-2", model: null },
                            ],
                        ],
                    ]) as never
                );

                await request(buildApp()).post("/api/contracts/7/send-email");
                await request(buildApp()).post("/api/contracts/7/send-email");

                const [withDevices, withoutDevices] = vi.mocked(sendEmail).mock.calls.map(([mail]) => mail.text);

                expect(withDevices).toContain("contratto di assistenza per NAS ufficio, Firewall, in vigore dal");
                expect(withoutDevices).toContain("contratto di assistenza, in vigore dal");
            });

            it("allega il logo inline quando c'è", async () => {
                vi.mocked(loadPrintableLogo).mockResolvedValue({
                    content: Buffer.from("logo-bytes"),
                    contentType: "image/png",
                } as never);

                await request(buildApp()).post("/api/contracts/7/send-email");

                const { attachments, html } = vi.mocked(sendEmail).mock.calls[0][0] as {
                    attachments: { cid?: string }[];
                    html: string;
                };
                expect(attachments[1]).toMatchObject({ cid: "logo-laboratorio", contentType: "image/png" });
                expect(html).toContain('src="cid:logo-laboratorio"');
            });

            it("senza firmato caricato risponde 400 e non invia", async () => {
                vi.mocked(getSignedContract).mockResolvedValue(undefined as never);

                const response = await request(buildApp()).post("/api/contracts/7/send-email");

                expect(response.status).toBe(400);
                expect(response.body.message).toBe("Carica il contratto firmato prima di inviarlo al cliente");
                expect(sendEmail).not.toHaveBeenCalled();
            });

            it("senza email del cliente risponde 400 e non invia", async () => {
                vi.mocked(getCustomerById).mockResolvedValue([{ id: 3, email: null }] as never);

                const response = await request(buildApp()).post("/api/contracts/7/send-email");

                expect(response.status).toBe(400);
                expect(response.body.message).toBe("Il cliente non ha un indirizzo email configurato");
                expect(sendEmail).not.toHaveBeenCalled();
            });

            it("su un contratto mancante risponde 404", async () => {
                vi.mocked(getContractById).mockResolvedValue([] as never);

                expect((await request(buildApp()).post("/api/contracts/9/send-email")).status).toBe(404);
                expect(sendEmail).not.toHaveBeenCalled();
            });

            it("oltre il tetto orario risponde 429 senza caricare il contratto", async () => {
                for (let sent = 0; sent < emailSendMaxPerWindow; sent += 1) {
                    consumeEmailSendSlot("senza-utente");
                }

                const response = await request(buildApp()).post("/api/contracts/7/send-email");

                expect(response.status).toBe(429);
                expect(getContractById).not.toHaveBeenCalled();
                expect(sendEmail).not.toHaveBeenCalled();
            });
        });
    });
});
