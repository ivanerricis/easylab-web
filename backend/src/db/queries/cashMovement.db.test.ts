import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../index";
import { cashMovementTable, interventionTable, reportTable } from "../schema";
import {
    assignTechnician,
    insertCollaborator,
    insertCustomer,
    insertIntervention,
    insertReport,
    insertTechnician,
    insertUser,
} from "../../test/db/fixtures";
import {
    createManualCashMovement,
    deleteManualCashMovement,
    extractReportRefs,
    findMissingReportIds,
    getCashSummary,
    listCashMovements,
    updateManualCashMovement,
} from "./cashMovement";
import { createIntervention, deleteInterventionById, updateInterventionById } from "./intervention";
import { createReport, deleteReportById, updateReportById } from "./report";

const timeZone = "Europe/Rome";

const cashRows = () => db.select().from(cashMovementTable).orderBy(cashMovementTable.id);
const cashRowOfReport = async (reportId: number) =>
    (await db.select().from(cashMovementTable).where(eq(cashMovementTable.reportId, reportId)))[0];
const cashRowOfIntervention = async (interventionId: number) =>
    (await db.select().from(cashMovementTable).where(eq(cashMovementTable.interventionId, interventionId)))[0];

const violation = async (action: () => Promise<unknown>) => {
    const error = await action().then(
        () => {
            throw new Error("la scrittura doveva essere rifiutata dal database");
        },
        (caught: unknown) => caught as { constraint?: string; cause?: { constraint?: string } }
    );

    return error.constraint ?? error.cause?.constraint;
};

const list = async (params: Partial<Parameters<typeof listCashMovements>[0]> = {}) =>
    (await listCashMovements({ timeZone, ...params })) as Awaited<ReturnType<typeof createManualCashMovement>>;

const deposit = (amountCents: number, occurredAt?: string, reason = "Fondo cassa") =>
    createManualCashMovement(
        { kind: "deposit", amountCents, reason, occurredAt: occurredAt ? new Date(occurredAt) : undefined },
        null
    );

const withdrawal = (amountCents: number, occurredAt?: string, reason = "Spesa") =>
    createManualCashMovement(
        { kind: "withdrawal", amountCents, reason, occurredAt: occurredAt ? new Date(occurredAt) : undefined },
        null
    );

/** Un report aperto già pronto a chiudersi: il collaboratore serve alla chiusura. */
const openReport = async (values: Partial<typeof reportTable.$inferInsert> = {}) => {
    const collaborator = await insertCollaborator();

    return insertReport({ collaboratorId: collaborator.id, ...values });
};

describe("cash_movement: vincoli", () => {
    it("rifiuta un importo nullo o negativo", async () => {
        const insert = (amountCents: number) =>
            db.insert(cashMovementTable).values({ kind: "deposit", amountCents, reason: "Prova" });

        expect(await violation(() => insert(0))).toBe("cash_movement_amount_check");
        expect(await violation(() => insert(-5))).toBe("cash_movement_amount_check");
    });

    it("rifiuta un'aggiunta senza motivazione o con la motivazione vuota", async () => {
        const insert = (reason: string | null) =>
            db.insert(cashMovementTable).values({ kind: "withdrawal", amountCents: 100, reason });

        expect(await violation(() => insert(null))).toBe("cash_movement_reason_check");
        expect(await violation(() => insert("   "))).toBe("cash_movement_reason_check");
    });

    it("rifiuta un riferimento che non corrisponde al tipo", async () => {
        const report = await insertReport();

        expect(await violation(() => db.insert(cashMovementTable).values({ kind: "report", amountCents: 100 }))).toBe(
            "cash_movement_reference_check"
        );
        expect(
            await violation(() =>
                db
                    .insert(cashMovementTable)
                    .values({ kind: "deposit", amountCents: 100, reason: "Prova", reportId: report.id })
            )
        ).toBe("cash_movement_reference_check");
    });

    it("un report sta in cassa una volta sola", async () => {
        const report = await insertReport();
        const insert = () =>
            db.insert(cashMovementTable).values({ kind: "report", amountCents: 100, reportId: report.id });
        await insert();

        expect(await violation(insert)).toBe("cash_movement_report_id_unique");
    });
});

describe("cassa e report", () => {
    it("un report creato già chiuso e pagato in contanti entra in cassa a nome di chi l'ha creato", async () => {
        const base = await openReport();
        const user = await insertUser();

        const [created] = await createReport(
            {
                customerId: base.customerId,
                deviceId: base.deviceId,
                issueId: base.issueId,
                collaboratorId: base.collaboratorId,
                settlement: "paid",
                paymentMethod: "cash",
                price: 50,
            },
            undefined,
            user.id
        );

        const row = await cashRowOfReport(created.id);

        expect(row).toMatchObject({ kind: "report", amountCents: 5000, createdByUserId: user.id, reason: null });
    });

    it("chiudere in contanti crea la riga, con la data di adesso e l'utente che lo fa", async () => {
        const report = await openReport();
        const user = await insertUser();
        const before = Date.now();

        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 50 }, undefined, user.id);

        const row = await cashRowOfReport(report.id);

        expect(row).toMatchObject({ kind: "report", amountCents: 5000, createdByUserId: user.id });
        expect(row.occurredAt.getTime()).toBeGreaterThanOrEqual(before - 2000);
    });

    it("un report ancora aperto, pagato con la carta o da fatturare (anche con i contanti), non entra in cassa", async () => {
        await openReport();
        const toCard = await openReport();
        const toInvoice = await openReport();

        await updateReportById(toCard.id, { settlement: "paid", paymentMethod: "card", price: 50 }, undefined, null);
        await updateReportById(
            toInvoice.id,
            { settlement: "to_invoice", paymentMethod: "cash", price: 50 },
            undefined,
            null
        );

        expect(await cashRows()).toEqual([]);
    });

    it("riaprire il report toglie la riga", async () => {
        const report = await openReport();
        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 50 });

        await updateReportById(report.id, { settlement: null, paymentMethod: "non_paid", price: 0 });

        expect(await cashRows()).toEqual([]);
    });

    it("passare alla carta toglie la riga", async () => {
        const report = await openReport();
        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 50 });

        await updateReportById(report.id, { paymentMethod: "card" });

        expect(await cashRows()).toEqual([]);
    });

    it("cambiare il prezzo aggiorna l'importo e lascia la data com'era", async () => {
        const report = await openReport();
        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 50 });
        const oldDate = new Date("2026-01-05T10:00:00Z");
        await db.update(cashMovementTable).set({ occurredAt: oldDate });

        await updateReportById(report.id, { price: 70 });

        const row = await cashRowOfReport(report.id);

        expect(row.amountCents).toBe(7000);
        expect(row.occurredAt).toEqual(oldDate);
        expect(row.updated_at).toEqual(expect.any(Date));
    });

    it("l'importo comprende il compenso del tecnico esterno, anche se cambia dopo", async () => {
        const report = await openReport();
        const technician = await insertTechnician();

        await updateReportById(
            report.id,
            { settlement: "paid", paymentMethod: "cash", price: 50 },
            { technicianId: technician.id, price: 30 }
        );
        expect((await cashRowOfReport(report.id)).amountCents).toBe(8000);

        await updateReportById(report.id, {}, { technicianId: technician.id, price: 45 });
        expect((await cashRowOfReport(report.id)).amountCents).toBe(9500);

        await updateReportById(report.id, {}, { technicianId: null, price: 0 });
        expect((await cashRowOfReport(report.id)).amountCents).toBe(5000);
    });

    it("ritoccare un report chiuso in contanti prima della cassa non lo porta in cassa", async () => {
        const collaborator = await insertCollaborator();
        const legacy = await insertReport({
            collaboratorId: collaborator.id,
            settlement: "paid",
            paymentMethod: "cash",
            price: 40,
        });
        await assignTechnician(legacy.id, (await insertTechnician()).id, 10);

        await updateReportById(legacy.id, { note: "Ritoccato", price: 45 }, { technicianId: null, price: 0 });

        expect(await cashRows()).toEqual([]);
    });

    it("eliminare il report porta via la riga (CASCADE)", async () => {
        const report = await openReport();
        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 50 });
        expect(await cashRows()).toHaveLength(1);

        await deleteReportById(report.id);

        expect(await cashRows()).toEqual([]);
    });
});

describe("cassa e interventi", () => {
    const paidCash = { status: "completed", settlement: "paid", paymentMethod: "cash", price: 80 } as const;

    it("un intervento creato già pagato in contanti entra in cassa", async () => {
        const base = await insertIntervention();
        const user = await insertUser();

        const [created] = await createIntervention(
            {
                type: "customer_site",
                interventionDate: "2026-01-01",
                customerId: base.customerId,
                collaboratorId: base.collaboratorId,
                ...paidCash,
            },
            user.id
        );

        expect(await cashRowOfIntervention(created.id)).toMatchObject({
            kind: "intervention",
            amountCents: 8000,
            createdByUserId: user.id,
        });
    });

    it("pagato in contanti entra, con la carta o da fatturare (anche con contanti) no", async () => {
        const cash = await insertIntervention();
        const card = await insertIntervention();
        const toInvoice = await insertIntervention();

        await updateInterventionById(cash.id, paidCash, null);
        await updateInterventionById(card.id, { ...paidCash, paymentMethod: "card" }, null);
        await updateInterventionById(
            toInvoice.id,
            { status: "completed", settlement: "to_invoice", paymentMethod: "cash", price: 80 },
            null
        );

        const rows = await cashRows();

        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ interventionId: cash.id, amountCents: 8000 });
    });

    it("tornare aperto toglie la riga; cambiare il prezzo aggiorna l'importo senza spostare la data", async () => {
        const intervention = await insertIntervention();
        await updateInterventionById(intervention.id, paidCash, null);
        const oldDate = new Date("2026-01-05T10:00:00Z");
        await db.update(cashMovementTable).set({ occurredAt: oldDate });

        await updateInterventionById(intervention.id, { price: 95 }, null);
        const row = await cashRowOfIntervention(intervention.id);

        expect(row.amountCents).toBe(9500);
        expect(row.occurredAt).toEqual(oldDate);

        await updateInterventionById(
            intervention.id,
            { status: "scheduled", settlement: null, paymentMethod: "non_paid" },
            null
        );

        expect(await cashRows()).toEqual([]);
    });

    it("un intervento già pagato prima della cassa, ritoccato, non entra; eliminarlo porta via la riga", async () => {
        const legacy = await insertIntervention({ ...paidCash });

        await updateInterventionById(legacy.id, { note: "Ritoccato" }, null);
        expect(await cashRows()).toEqual([]);

        const intervention = await insertIntervention();
        await updateInterventionById(intervention.id, paidCash, null);
        expect(await cashRows()).toHaveLength(1);

        await deleteInterventionById(intervention.id);
        expect(await cashRows()).toEqual([]);
    });

    it("la riga di cassa e l'intervento si scrivono insieme: un fallimento annulla entrambi", async () => {
        const intervention = await insertIntervention();
        // Pagato senza metodo: il CHECK dell'intervento rifiuta l'UPDATE, e di cassa non resta niente.
        await expect(
            updateInterventionById(intervention.id, { status: "completed", settlement: "paid", price: 80 }, null)
        ).rejects.toBeDefined();

        expect(await cashRows()).toEqual([]);
        expect(
            (await db.select().from(interventionTable).where(eq(interventionTable.id, intervention.id)))[0].status
        ).toBe("scheduled");
    });
});

describe("lista con saldo progressivo", () => {
    // Giorni a Roma: 10 marzo, 11 marzo (le 00:30 locali sono ancora le 23:30 UTC del 10), 12 marzo.
    const seed = async () => {
        const first = (await deposit(10000, "2026-03-10T09:00:00Z"))[0];
        const second = (await withdrawal(3000, "2026-03-10T23:30:00Z"))[0];
        const third = (await deposit(2050, "2026-03-12T09:00:00Z"))[0];

        return { first, second, third };
    };

    it("il saldo dopo ogni movimento, dal più recente", async () => {
        await seed();

        const items = await list();

        expect(items.map((item) => [item.kind, item.amount, item.balance])).toEqual([
            ["deposit", 20.5, 90.5],
            ["withdrawal", 30, 70],
            ["deposit", 100, 100],
        ]);
    });

    it("il saldo non cambia con i filtri né con la pagina", async () => {
        const { second, third } = await seed();

        const onlyWithdrawals = await list({ kind: "withdrawal" });
        const page1 = (await list({ page: 1, pageSize: 2 })) as unknown as {
            items: { id: number; balance: number }[];
            totalItems: number;
        };
        const page2 = (await list({ page: 2, pageSize: 2 })) as unknown as {
            items: { id: number; balance: number }[];
            totalItems: number;
        };

        expect(onlyWithdrawals.map((item) => [item.id, item.balance])).toEqual([[second.id, 70]]);
        expect(page1.items.map((item) => item.id)).toEqual([third.id, second.id]);
        expect(page2.items.map((item) => item.balance)).toEqual([100]);
        expect(page1.totalItems).toBe(3);
    });

    it("l'ordine crescente e il periodo nel fuso del laboratorio", async () => {
        const { second, third } = await seed();

        // Il prelievo è del 10 marzo alle 23:30 UTC: a Roma è l'11 alle 00:30.
        const eleventh = await list({ dateFrom: "2026-03-11", dateTo: "2026-03-11" });
        const fromEleventh = await list({ dateFrom: "2026-03-11", sortOrder: "asc" });

        expect(eleventh.map((item) => item.id)).toEqual([second.id]);
        expect(fromEleventh.map((item) => item.id)).toEqual([second.id, third.id]);
        expect(fromEleventh.map((item) => item.balance)).toEqual([70, 90.5]);
    });

    it("cerca per motivazione, cliente e numero", async () => {
        const customer = await insertCustomer({ firstName: "Marcello", lastName: "Verdi" });
        const report = await openReport({ customerId: customer.id });
        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 60 }, undefined, null);
        await deposit(5000, undefined, "Fondo per il resto");

        const byReason = await list({ search: "resto" });
        const byCustomer = await list({ search: "marcello" });
        const byWords = await list({ search: "Marcello Verdi" });
        const byReportNumber = await list({ search: String(report.id) });

        expect(byReason.map((item) => item.kind)).toEqual(["deposit"]);
        expect(byCustomer.map((item) => item.kind)).toEqual(["report"]);
        expect(byWords.map((item) => item.kind)).toEqual(["report"]);
        expect(byReportNumber.map((item) => item.kind)).toContain("report");
    });

    it("il movimento di un report porta cliente, descrizione e chi l'ha registrato", async () => {
        const customer = await insertCustomer({ firstName: "Anna", lastName: "Neri" });
        const user = await insertUser({ username: "Ivan" });
        const report = await openReport({ customerId: customer.id, issueDescription: "Non si accende" });
        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 60 }, undefined, user.id);

        const [item] = await list();

        expect(item).toMatchObject({
            kind: "report",
            amount: 60,
            reportId: report.id,
            interventionId: null,
            reason: null,
            customer: "Anna Neri",
            createdBy: "Ivan",
            balance: 60,
        });
        expect(item.description).toContain("Non si accende");
    });

    it("il movimento di un intervento ha la descrizione, o il tipo se manca", async () => {
        const intervention = await insertIntervention();
        await updateInterventionById(
            intervention.id,
            { status: "completed", settlement: "paid", paymentMethod: "cash", price: 20 },
            null
        );

        const [item] = await list();

        expect(item).toMatchObject({ kind: "intervention", interventionId: intervention.id });
        expect(item.description).toBe("Intervento in sede");
    });
});

describe("riepilogo", () => {
    it("saldo attuale, di apertura e di chiusura, e totali del periodo", async () => {
        await deposit(10000, "2026-03-10T09:00:00Z");
        await withdrawal(3000, "2026-03-11T09:00:00Z");
        await deposit(2050, "2026-03-12T09:00:00Z");
        await withdrawal(500, "2026-03-13T09:00:00Z");

        const summary = await getCashSummary({ dateFrom: "2026-03-11", dateTo: "2026-03-12", timeZone });

        expect(summary).toEqual({
            balance: 85.5,
            openingBalance: 100,
            closingBalance: 90.5,
            totals: {
                report: { amount: 0, count: 0 },
                intervention: { amount: 0, count: 0 },
                deposit: { amount: 20.5, count: 1 },
                withdrawal: { amount: 30, count: 1 },
            },
        });
    });

    it("senza periodo l'apertura è 0 e la chiusura è il saldo attuale", async () => {
        await deposit(10000, "2026-03-10T09:00:00Z");

        expect(await getCashSummary({ timeZone })).toMatchObject({
            balance: 100,
            openingBalance: 0,
            closingBalance: 100,
            totals: { deposit: { amount: 100, count: 1 } },
        });
    });

    it("con la cassa vuota è tutto a zero", async () => {
        expect(await getCashSummary({ dateFrom: "2026-03-01", timeZone })).toMatchObject({
            balance: 0,
            openingBalance: 0,
            closingBalance: 0,
        });
    });
});

describe("aggiunte e prelievi", () => {
    it("un prelievo oltre il saldo è rifiutato, con il saldo attuale nel messaggio", async () => {
        await deposit(1050);

        await expect(withdrawal(1100)).rejects.toMatchObject({
            statusCode: 400,
            message: "Non ci sono abbastanza contanti in cassa: il saldo attuale è 10,50 €.",
        });
        expect(await cashRows()).toHaveLength(1);
        await expect(withdrawal(1050)).resolves.toHaveLength(1);
    });

    it("eliminare un'aggiunta già spesa, o ridurla sotto il speso, è rifiutato", async () => {
        const [added] = await deposit(5000);
        await withdrawal(4000);

        await expect(deleteManualCashMovement(added.id)).rejects.toMatchObject({ statusCode: 400 });
        await expect(updateManualCashMovement(added.id, { amountCents: 3000 })).rejects.toMatchObject({
            statusCode: 400,
        });
        await expect(updateManualCashMovement(added.id, { kind: "withdrawal" })).rejects.toMatchObject({
            statusCode: 400,
        });
        await expect(updateManualCashMovement(added.id, { amountCents: 9000 })).resolves.toHaveLength(1);
    });

    it("correggere la motivazione di un prelievo non tocca il saldo; eliminarlo rimette i contanti", async () => {
        await deposit(5000);
        const [spent] = await withdrawal(2000);

        await expect(updateManualCashMovement(spent.id, { reason: "Corretta" })).resolves.toMatchObject([
            { reason: "Corretta", balance: 30 },
        ]);
        await expect(deleteManualCashMovement(spent.id)).resolves.toHaveLength(1);
        expect((await getCashSummary({ timeZone })).balance).toBe(50);
    });

    it("cambiare il tipo dà la riga aggiornata col saldo giusto, se i contanti bastano", async () => {
        const [added] = await deposit(5000);
        await deposit(5000);

        const [moved] = await updateManualCashMovement(added.id, { kind: "withdrawal", amountCents: 100 });

        expect(moved).toMatchObject({ kind: "withdrawal", amount: 1 });
        expect((await getCashSummary({ timeZone })).balance).toBe(49);
    });

    it("le righe automatiche non si modificano né si eliminano: 409", async () => {
        const report = await openReport();
        await updateReportById(report.id, { settlement: "paid", paymentMethod: "cash", price: 50 });
        const intervention = await insertIntervention();
        await updateInterventionById(
            intervention.id,
            { status: "completed", settlement: "paid", paymentMethod: "cash", price: 20 },
            null
        );
        const reportRow = await cashRowOfReport(report.id);
        const interventionRow = await cashRowOfIntervention(intervention.id);

        await expect(updateManualCashMovement(reportRow.id, { reason: "Prova" })).rejects.toMatchObject({
            statusCode: 409,
            message: "Questo movimento si modifica dal report",
        });
        await expect(deleteManualCashMovement(interventionRow.id)).rejects.toMatchObject({
            statusCode: 409,
            message: "Questo movimento si modifica dall'intervento",
        });
    });

    it("un movimento che non esiste dà un elenco vuoto", async () => {
        expect(await updateManualCashMovement(999_999, { reason: "Prova" })).toEqual([]);
        expect(await deleteManualCashMovement(999_999)).toEqual([]);
    });

    it("scritture in parallelo non spendono due volte gli stessi contanti", async () => {
        await deposit(1000);

        const results = await Promise.allSettled([withdrawal(800), withdrawal(800), withdrawal(800)]);

        expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
        expect((await getCashSummary({ timeZone })).balance).toBe(2);
    });
});

describe("#numero nelle motivazioni", () => {
    it("riconosce più numeri, senza ripetizioni", () => {
        expect(extractReportRefs("Report #12 e #7, ancora #12; non #abc né 5")).toEqual([12, 7]);
        expect(extractReportRefs("niente")).toEqual([]);
    });

    it("un report inesistente blocca il salvataggio, con il numero nel messaggio", async () => {
        await expect(deposit(1000, undefined, "Vedi #999")).rejects.toMatchObject({
            statusCode: 400,
            message: "Il report #999 non esiste.",
        });
        await expect(deposit(1000, undefined, "Vedi #5 e #6")).rejects.toMatchObject({
            message: "I report #5, #6 non esistono.",
        });
        expect(await cashRows()).toEqual([]);
    });

    it("un report esistente passa, in creazione e in modifica", async () => {
        const report = await insertReport();

        const [added] = await deposit(1000, undefined, `Acconto del report #${report.id}`);

        await expect(updateManualCashMovement(added.id, { reason: "Vedi #999" })).rejects.toMatchObject({
            statusCode: 400,
        });
        await expect(updateManualCashMovement(added.id, { reason: `Saldo di #${report.id}` })).resolves.toHaveLength(1);
    });

    it("findMissingReportIds dice quali non esistono, anche oltre l'intero a 32 bit", async () => {
        const report = await insertReport();

        expect(await findMissingReportIds([report.id, 4242, 99_999_999_999])).toEqual([4242, 99_999_999_999]);
        expect(await findMissingReportIds([])).toEqual([]);
    });
});
