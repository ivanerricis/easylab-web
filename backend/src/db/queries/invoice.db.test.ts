import { describe, expect, it } from "vitest";
import { insertCollaborator, insertCustomer, insertIntervention, insertLabIntervention } from "../../test/db/fixtures";
import { findInvoiceConflict } from "./invoice";

/**
 * Una fattura può coprire più interventi (0055), laboratori compresi (0066, che erano i report):
 * lo stesso numero nello stesso anno è la stessa fattura, ammessa solo con lo stesso cliente e la
 * stessa data di fattura.
 */
describe("findInvoiceConflict: una fattura su più interventi", () => {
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

    const invoicedLab = async (customerId: number, invoiceNumber: string, invoiceDate: string) =>
        insertLabIntervention({
            customerId,
            settlement: "invoiced",
            invoiceNumber,
            invoiceDate,
            collaboratorId: (await insertCollaborator()).id,
        });

    describe("interventi in sede, da remoto e consegne (0055)", () => {
        it("nessun conflitto con lo stesso cliente e la stessa data di fattura, anche con interventi in giorni diversi", async () => {
            const customer = await insertCustomer();
            await invoicedIntervention(customer.id, "12", "2026-12-03", "2026-11-05");

            expect(
                await findInvoiceConflict({
                    excludeId: null,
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
                    excludeId: null,
                    customerId: other.id,
                    invoiceNumber: "12",
                    invoiceDate: "2026-12-03",
                })
            ).toMatchObject({ id: existing.id, customerId: owner.id });
        });

        it("trova lo stesso cliente con un'altra data di fattura nello stesso anno", async () => {
            const customer = await insertCustomer();
            const existing = await invoicedIntervention(customer.id, "12", "2026-12-03");

            expect(
                await findInvoiceConflict({
                    excludeId: null,
                    customerId: customer.id,
                    invoiceNumber: "12",
                    invoiceDate: "2026-12-04",
                })
            ).toMatchObject({ id: existing.id, invoiceDate: "2026-12-03" });
        });

        it("ignora un altro anno e l'intervento che si sta modificando", async () => {
            const owner = await insertCustomer();
            const other = await insertCustomer();
            const existing = await invoicedIntervention(owner.id, "12", "2025-12-03");

            expect(
                await findInvoiceConflict({
                    excludeId: null,
                    customerId: other.id,
                    invoiceNumber: "12",
                    invoiceDate: "2026-01-10",
                })
            ).toBeNull();
            expect(
                await findInvoiceConflict({
                    excludeId: existing.id,
                    customerId: other.id,
                    invoiceNumber: "12",
                    invoiceDate: "2025-05-01",
                })
            ).toBeNull();
        });
    });

    describe("laboratori e altri interventi insieme", () => {
        it("stesso cliente e stessa data di fattura: la fattura si può dividere tra un laboratorio e un intervento", async () => {
            const customer = await insertCustomer();
            await invoicedIntervention(customer.id, "20", "2026-12-03");
            await invoicedLab(customer.id, "20", "2026-12-03");

            expect(
                await findInvoiceConflict({
                    excludeId: null,
                    customerId: customer.id,
                    invoiceNumber: "20",
                    invoiceDate: "2026-12-03",
                })
            ).toBeNull();
        });

        it("un laboratorio con quel numero e un altro cliente è un conflitto", async () => {
            const owner = await insertCustomer({ firstName: "Mario", lastName: "Rossi" });
            const other = await insertCustomer();
            const lab = await invoicedLab(owner.id, "21", "2026-12-03");

            expect(
                await findInvoiceConflict({
                    excludeId: 999999,
                    customerId: other.id,
                    invoiceNumber: "21",
                    invoiceDate: "2026-12-03",
                })
            ).toMatchObject({ id: lab.id, customerId: owner.id });
        });

        it("esclude solo la riga che si sta scrivendo", async () => {
            const owner = await insertCustomer();
            const other = await insertCustomer();
            const lab = await invoicedLab(owner.id, "23", "2026-12-03");
            const second = await invoicedIntervention(owner.id, "23", "2026-12-03");
            const params = { customerId: other.id, invoiceNumber: "23", invoiceDate: "2026-12-03" };

            expect(await findInvoiceConflict({ excludeId: lab.id, ...params })).toMatchObject({ id: second.id });
            expect(await findInvoiceConflict({ excludeId: second.id, ...params })).toMatchObject({ id: lab.id });
        });
    });
});
