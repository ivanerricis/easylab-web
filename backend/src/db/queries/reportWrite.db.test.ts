import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../index";
import { reportTable, reportTechnicianTable } from "../schema";
import {
    assignTechnician,
    insertCollaborator,
    insertIssue,
    insertReport,
    insertTechnician,
} from "../../test/db/fixtures";
import { createReport, deleteReportById, getReportDetailById, updateReportById } from "./report";

const technicianRowsOf = (reportId: number) =>
    db.select().from(reportTechnicianTable).where(eq(reportTechnicianTable.reportId, reportId));

/**
 * Il tecnico esterno si scrive con il report, nella stessa transazione. Prima era una risorsa a
 * parte, e le pagine riconciliavano a mano aggiunta, aggiornamento, sostituzione e rimozione.
 */
describe("createReport / updateReportById: il tecnico esterno", () => {
    it("crea il report e la riga del suo tecnico", async () => {
        const base = await insertReport();
        const technician = await insertTechnician();

        const [created] = await createReport(
            { customerId: base.customerId, deviceId: base.deviceId, issueId: base.issueId },
            { technicianId: technician.id, price: 40 }
        );

        expect(await technicianRowsOf(created.id)).toEqual([
            {
                reportId: created.id,
                technicianId: technician.id,
                price: 40,
                created_at: expect.any(Date),
                updated_at: null,
            },
        ]);
    });

    it("sostituisce il tecnico e il compenso sulla stessa riga", async () => {
        const report = await insertReport();
        const [first, second] = [await insertTechnician(), await insertTechnician()];
        await assignTechnician(report.id, first.id, 10);

        await updateReportById(report.id, {}, { technicianId: second.id, price: 25 });

        expect(await technicianRowsOf(report.id)).toEqual([
            {
                reportId: report.id,
                technicianId: second.id,
                price: 25,
                created_at: expect.any(Date),
                updated_at: expect.any(Date),
            },
        ]);
    });

    it("con technicianId null toglie il tecnico", async () => {
        const report = await insertReport();
        await assignTechnician(report.id, (await insertTechnician()).id, 10);

        await updateReportById(report.id, { note: "Senza tecnico" }, { technicianId: null, price: 0 });

        expect(await technicianRowsOf(report.id)).toEqual([]);
    });

    it("senza il tecnico nella richiesta lascia la riga com'è", async () => {
        const report = await insertReport();
        const technician = await insertTechnician();
        await assignTechnician(report.id, technician.id, 10);

        await updateReportById(report.id, { note: "Solo la nota" });

        expect(await technicianRowsOf(report.id)).toHaveLength(1);
    });

    it("un tecnico inesistente annulla anche la modifica al report", async () => {
        const report = await insertReport({ note: "Prima" });

        await expect(
            updateReportById(report.id, { note: "Dopo" }, { technicianId: 999_999, price: 5 })
        ).rejects.toThrow();

        const [detail] = await getReportDetailById(report.id);
        expect(detail.note).toBe("Prima");
    });
});

/**
 * Q2: il totale (prezzo interno + compenso del tecnico) e D5: il problema (descrizione scritta
 * a mano se c'è, altrimenti l'etichetta del difetto) arrivano già calcolati dalla query, non più
 * ricalcolati dalla rotta della ricevuta (`routes/reports.ts`).
 */
describe("getReportDetailById: totalPrice e issueText", () => {
    it("somma prezzo interno e compenso del tecnico esterno", async () => {
        const report = await insertReport({ price: 40 });
        await assignTechnician(report.id, (await insertTechnician()).id, 25);

        const [detail] = await getReportDetailById(report.id);

        expect(detail.totalPrice).toBe(65);
    });

    it("resta il solo prezzo interno senza un tecnico esterno", async () => {
        const report = await insertReport({ price: 40 });

        const [detail] = await getReportDetailById(report.id);

        expect(detail.totalPrice).toBe(40);
    });

    it("usa la descrizione scritta a mano quando c'è", async () => {
        const issue = await insertIssue("Altro");
        const report = await insertReport({ issueId: issue.id, issueDescription: "Non carica più" });

        const [detail] = await getReportDetailById(report.id);

        expect(detail.issueText).toBe("Non carica più");
    });

    it("ripiega sull'etichetta del difetto quando la descrizione manca", async () => {
        const issue = await insertIssue("Schermo rotto");
        const report = await insertReport({ issueId: issue.id, issueDescription: null });

        const [detail] = await getReportDetailById(report.id);

        expect(detail.issueText).toBe("Schermo rotto");
    });
});

describe("chiusura (migration 0064_report_settlement)", () => {
    it("un report nasce aperto, senza fattura, e si chiude fino a fatturato e si riapre", async () => {
        const collaborator = await insertCollaborator();
        const report = await insertReport();

        expect(report).toMatchObject({ settlement: null, invoiceNumber: null, invoiceDate: null });

        const [toInvoice] = await updateReportById(report.id, {
            settlement: "to_invoice",
            collaboratorId: collaborator.id,
        });
        expect(toInvoice.settlement).toBe("to_invoice");
        expect((await getReportDetailById(report.id))[0].settlement).toBe("to_invoice");

        const [invoiced] = await updateReportById(report.id, {
            settlement: "invoiced",
            invoiceNumber: "42",
            invoiceDate: "2026-03-04",
        });
        expect(invoiced).toMatchObject({ settlement: "invoiced", invoiceNumber: "42", invoiceDate: "2026-03-04" });

        const [reopened] = await updateReportById(report.id, {
            settlement: null,
            invoiceNumber: null,
            invoiceDate: null,
        });
        expect(reopened).toMatchObject({ settlement: null, invoiceNumber: null, invoiceDate: null });
    });

    const violation = (values: Partial<typeof reportTable.$inferInsert>) => async () => {
        const base = await insertReport();

        return db.insert(reportTable).values({
            customerId: base.customerId,
            deviceId: base.deviceId,
            issueId: base.issueId,
            ...values,
        });
    };

    it("rifiuta una chiusura sconosciuta", async () => {
        const collaborator = await insertCollaborator();

        await expect(
            violation({ settlement: "contract" as never, collaboratorId: collaborator.id })()
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "report_settlement_check" } });
    });

    it("rifiuta un pagamento incoerente con la chiusura", async () => {
        const collaborator = await insertCollaborator();

        // Aperto o non dovuto non hanno un pagamento; pagato ha contanti o carta. (Non dovuto con
        // carta non si prova qui: o il prezzo è 0 e vince il CHECK del prezzo con la carta, o è
        // maggiore di 0 e vince quello del non dovuto; è nel test sotto.)
        await expect(
            violation({ settlement: "paid", price: 5, collaboratorId: collaborator.id })()
        ).rejects.toMatchObject({
            cause: { code: "23514", constraint: "report_settlement_payment_check" },
        });
        await expect(violation({ settlement: null, paymentMethod: "card", price: 5 })()).rejects.toMatchObject({
            cause: { code: "23514", constraint: "report_settlement_payment_check" },
        });
    });

    it("accetta carta o contanti anche su un report da fatturare o fatturato", async () => {
        const collaborator = await insertCollaborator();

        await expect(
            insertReport({ settlement: "to_invoice", paymentMethod: "card", price: 5, collaboratorId: collaborator.id })
        ).resolves.toMatchObject({ settlement: "to_invoice", paymentMethod: "card" });
    });

    it("il prezzo interno resta in ogni stato tranne non dovuto, che ha prezzo 0", async () => {
        const collaborator = await insertCollaborator();

        // Aperto, da fatturare e fatturato tengono il prezzo anche senza incasso.
        await expect(insertReport({ settlement: null, price: 30 })).resolves.toMatchObject({ price: 30 });
        await expect(
            insertReport({
                settlement: "to_invoice",
                paymentMethod: "non_paid",
                price: 30,
                collaboratorId: collaborator.id,
            })
        ).resolves.toMatchObject({ price: 30 });
        await expect(
            insertReport({ settlement: "not_due", price: 0, collaboratorId: collaborator.id })
        ).resolves.toMatchObject({
            price: 0,
        });
        await expect(
            violation({ settlement: "not_due", price: 30, collaboratorId: collaborator.id })()
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "report_not_due_price_check" } });
    });

    it("numero e data della fattura ci sono esattamente sul fatturato", async () => {
        const collaborator = await insertCollaborator();

        await expect(violation({ settlement: "invoiced", collaboratorId: collaborator.id })()).rejects.toMatchObject({
            cause: { code: "23514", constraint: "report_invoice_fields_check" },
        });
        await expect(
            violation({
                settlement: "to_invoice",
                invoiceNumber: "1",
                invoiceDate: "2026-01-01",
                collaboratorId: collaborator.id,
            })()
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "report_invoice_fields_check" } });
        await expect(
            violation({ settlement: "invoiced", invoiceNumber: "1", collaboratorId: collaborator.id })()
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "report_invoice_fields_check" } });
    });
});
describe("deleteReportById", () => {
    // Il difetto trovato nella revisione del 2026-09-18: la chiave esterna era "no action", e
    // un report con un tecnico non si poteva eliminare. Migration 0032.
    it("elimina anche un report che ha un tecnico esterno, e la riga del tecnico con lui", async () => {
        const report = await insertReport();
        await assignTechnician(report.id, (await insertTechnician()).id, 10);

        await expect(deleteReportById(report.id)).resolves.toHaveLength(1);
        expect(await technicianRowsOf(report.id)).toEqual([]);
    });
});

/**
 * Le due regole di dominio del report (migration 0035_report_domain_checks): prima erano
 * scritte a mano nelle rotte, in due copie ciascuna che potevano allontanarsi nelle parole (vedi
 * `reports.test.ts`, che prova la stessa cosa passando dalla rotta con la scrittura mockata).
 * Qui invece si scrive per davvero sul database — anche con un `db.insert` diretto, che non
 * passa da nessuna rotta — a prova che il vincolo è del database e non solo della rotta.
 */
describe("report: i due CHECK di riga (migration 0035_report_domain_checks)", () => {
    // drizzle avvolge l'errore di Postgres in un `DrizzleQueryError`: `code` e `constraint` sono
    // sull'errore originale, che sta in `.cause`, non sull'oggetto rifiutato direttamente.
    it("un INSERT diretto pagato in contanti con prezzo zero è rifiutato da Postgres", async () => {
        const base = await insertReport();

        await expect(
            db.insert(reportTable).values({
                customerId: base.customerId,
                deviceId: base.deviceId,
                issueId: base.issueId,
                paymentMethod: "cash",
                price: 0,
            })
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "report_paid_price_check" } });
    });

    it("un INSERT diretto chiuso senza collaboratore è rifiutato da Postgres", async () => {
        const base = await insertReport();

        await expect(
            db.insert(reportTable).values({
                customerId: base.customerId,
                deviceId: base.deviceId,
                issueId: base.issueId,
                settlement: "not_due",
                collaboratorId: null,
            })
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "report_closed_collaborator_check" } });
    });

    it("un pagamento in contanti con prezzo positivo è accettato", async () => {
        const collaborator = await insertCollaborator();

        await expect(
            insertReport({ settlement: "paid", collaboratorId: collaborator.id, paymentMethod: "cash", price: 10 })
        ).resolves.toMatchObject({ paymentMethod: "cash", price: 10 });
    });

    it("un report chiuso con un collaboratore è accettato", async () => {
        const collaborator = await insertCollaborator();

        await expect(insertReport({ settlement: "not_due", collaboratorId: collaborator.id })).resolves.toMatchObject({
            settlement: "not_due",
            collaboratorId: collaborator.id,
        });
    });

    it("un UPDATE che porta il prezzo a zero con un metodo di pagamento già 'cash' è rifiutato", async () => {
        const collaborator = await insertCollaborator();
        const report = await insertReport({
            settlement: "paid",
            collaboratorId: collaborator.id,
            paymentMethod: "cash",
            price: 50,
        });

        await expect(updateReportById(report.id, { price: 0 })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "report_paid_price_check" },
        });
    });

    it("un UPDATE che svuota il collaboratore di un report già chiuso è rifiutato", async () => {
        const collaborator = await insertCollaborator();
        const report = await insertReport({ settlement: "not_due", collaboratorId: collaborator.id });

        await expect(updateReportById(report.id, { collaboratorId: null })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "report_closed_collaborator_check" },
        });
    });
});

describe("updated_at", () => {
    it("resta vuoto alla creazione e si riempie alla prima modifica", async () => {
        const report = await insertReport();
        expect(report.updated_at).toBeNull();

        const [updated] = await updateReportById(report.id, { note: "Modificato" });

        expect(updated.updated_at).toBeInstanceOf(Date);
    });
});
