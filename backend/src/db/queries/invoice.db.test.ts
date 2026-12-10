import { describe, expect, it } from "vitest";
import { insertCollaborator, insertCustomer, insertIntervention, insertReport } from "../../test/db/fixtures";
import { findInvoiceConflict } from "./invoice";

/**
 * Una fattura può coprire più interventi (0055) e più report (0064): lo stesso numero nello stesso
 * anno è la stessa fattura, ammessa solo con lo stesso cliente e la stessa data di fattura. Il
 * numero è unico tra le due tabelle, non per tabella.
 */
describe("findInvoiceConflict: una fattura su più righe, interventi e report", () => {
    const invoicedIntervention = (
        customerId: number,
        invoiceNumber: string,
        invoiceDate: string,
        interventionDate?: string
    ) =>
        insertIntervention({
            customerId,
            settlement: "invoiced",
            invoiceNumber,
            invoiceDate,
            ...(interventionDate ? { interventionDate } : {}),
        });

    const invoicedReport = async (customerId: number, invoiceNumber: string, invoiceDate: string) =>
        insertReport({
            customerId,
            settlement: "invoiced",
            invoiceNumber,
            invoiceDate,
            collaboratorId: (await insertCollaborator()).id,
        });

    describe("solo interventi (0055)", () => {
        it("nessun conflitto con lo stesso cliente e la stessa data di fattura, anche con interventi in giorni diversi", async () => {
            const customer = await insertCustomer();
            await invoicedIntervention(customer.id, "12", "2026-12-03", "2026-11-05");

            expect(
                await findInvoiceConflict({
                    exclude: null,
                    customerId: customer.id,
                    invoiceNumber: "12",
                    invoiceDate: "2026-12-03",
                })
            ).toBeNull();
        });

        it("trova l'intervento di un altro cliente con lo stesso numero nello stesso anno", async () => {
            const owner = await insertCustomer({ firstName: "Mario", lastName: "Rossi" });
            const other = await insertCustomer();
            const existing = await invoicedIntervention(owner.id, "12", "2026-12-03");

            expect(
                await findInvoiceConflict({
                    exclude: null,
                    customerId: other.id,
                    invoiceNumber: "12",
                    invoiceDate: "2026-12-03",
                })
            ).toMatchObject({ kind: "intervention", id: existing.id, customerId: owner.id });
        });

        it("trova lo stesso cliente con un'altra data di fattura nello stesso anno", async () => {
            const customer = await insertCustomer();
            const existing = await invoicedIntervention(customer.id, "12", "2026-12-03");

            expect(
                await findInvoiceConflict({
                    exclude: null,
                    customerId: customer.id,
                    invoiceNumber: "12",
                    invoiceDate: "2026-12-04",
                })
            ).toMatchObject({ kind: "intervention", id: existing.id, invoiceDate: "2026-12-03" });
        });

        it("ignora un altro anno e l'intervento che si sta modificando", async () => {
            const owner = await insertCustomer();
            const other = await insertCustomer();
            const existing = await invoicedIntervention(owner.id, "12", "2025-12-03");

            expect(
                await findInvoiceConflict({
                    exclude: null,
                    customerId: other.id,
                    invoiceNumber: "12",
                    invoiceDate: "2026-01-10",
                })
            ).toBeNull();
            expect(
                await findInvoiceConflict({
                    exclude: { kind: "intervention", id: existing.id },
                    customerId: other.id,
                    invoiceNumber: "12",
                    invoiceDate: "2025-05-01",
                })
            ).toBeNull();
        });
    });

    describe("report e interventi insieme (0064)", () => {
        it("stesso cliente e stessa data di fattura: la fattura si può dividere tra un report e un intervento", async () => {
            const customer = await insertCustomer();
            await invoicedIntervention(customer.id, "20", "2026-12-03");
            await invoicedReport(customer.id, "20", "2026-12-03");

            // Un terzo, di qualunque tipo, con gli stessi dati: nessun conflitto.
            expect(
                await findInvoiceConflict({
                    exclude: null,
                    customerId: customer.id,
                    invoiceNumber: "20",
                    invoiceDate: "2026-12-03",
                })
            ).toBeNull();
        });

        it("un report con quel numero e un altro cliente è un conflitto per un intervento, e lo dice", async () => {
            const owner = await insertCustomer({ firstName: "Mario", lastName: "Rossi" });
            const other = await insertCustomer();
            const report = await invoicedReport(owner.id, "21", "2026-12-03");

            expect(
                await findInvoiceConflict({
                    exclude: { kind: "intervention", id: 999999 },
                    customerId: other.id,
                    invoiceNumber: "21",
                    invoiceDate: "2026-12-03",
                })
            ).toMatchObject({ kind: "report", id: report.id, customerId: owner.id });
        });

        it("un intervento con quel numero e un'altra data è un conflitto per un report", async () => {
            const customer = await insertCustomer();
            const intervention = await invoicedIntervention(customer.id, "22", "2026-12-03");

            expect(
                await findInvoiceConflict({
                    exclude: null,
                    customerId: customer.id,
                    invoiceNumber: "22",
                    invoiceDate: "2026-12-10",
                })
            ).toMatchObject({ kind: "intervention", id: intervention.id, invoiceDate: "2026-12-03" });
        });

        // Gli id dei due elenchi partono entrambi da 1 e si sovrappongono: escludere per solo id
        // toglierebbe dal confronto anche la riga dell'altra tabella con lo stesso id.
        it("esclude la riga che si sta scrivendo per tabella e id, non per solo id", async () => {
            const owner = await insertCustomer();
            const other = await insertCustomer();
            const report = await invoicedReport(owner.id, "23", "2026-12-03");
            const sameIdIntervention = await invoicedIntervention(owner.id, "23", "2026-12-03");
            const params = { customerId: other.id, invoiceNumber: "23", invoiceDate: "2026-12-03" };

            // Si sta modificando il report: resta il conflitto con l'intervento.
            expect(await findInvoiceConflict({ exclude: { kind: "report", id: report.id }, ...params })).toMatchObject({
                kind: "intervention",
                id: sameIdIntervention.id,
            });
            // Si sta modificando l'intervento: resta il conflitto con il report.
            expect(
                await findInvoiceConflict({ exclude: { kind: "intervention", id: sameIdIntervention.id }, ...params })
            ).toMatchObject({ kind: "report", id: report.id });
        });

        it("ignora un altro anno anche tra report e interventi", async () => {
            const owner = await insertCustomer();
            const other = await insertCustomer();
            await invoicedReport(owner.id, "24", "2025-12-03");

            expect(
                await findInvoiceConflict({
                    exclude: null,
                    customerId: other.id,
                    invoiceNumber: "24",
                    invoiceDate: "2026-01-10",
                })
            ).toBeNull();
        });
    });
});
