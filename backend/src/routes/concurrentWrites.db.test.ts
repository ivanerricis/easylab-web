import express from "express";
import request from "supertest";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../db";
import { customerFolderTable, interventionTable } from "../db/schema";
import { updateFolder } from "../db/queries/customerFile";
import { errorHandler } from "../middleware/errorHandler";
import { insertCustomer, insertIntervention, insertUser } from "../test/db/fixtures";
import interventionsRouter from "./interventions";

/** Due persone che salvano nello stesso momento, su un Postgres vero. */
const buildApp = (userId: number) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
        req.user = { id: userId } as Express.Request["user"];
        next();
    });
    app.use("/api/interventions", interventionsRouter);
    app.use(errorHandler);
    return app;
};

/** Un intervento completo, che la PUT accetta: da fatturare. */
const toInvoice = {
    settlement: "to_invoice",
    paymentMethod: "non_paid",
    price: null,
    problem: "Rete assente",
    description: "Sostituito cavo",
    startTime: "09:00",
    endTime: "10:00",
} as const;

const readIntervention = async (id: number) =>
    (await db.select().from(interventionTable).where(eq(interventionTable.id, id)))[0];

describe("salvataggi insieme", { timeout: 30_000 }, () => {
    it("il pagamento e la nota salvati insieme restano tutti e due", async () => {
        const app = buildApp((await insertUser()).id);

        // Più volte: prima della coda bastava una sovrapposizione per perdere il pagamento.
        for (let round = 0; round < 5; round += 1) {
            const { id } = await insertIntervention(toInvoice);

            const responses = await Promise.all([
                request(app)
                    .put(`/api/interventions/${id}`)
                    .send({ settlement: "paid", paymentMethod: "cash", price: 50 }),
                request(app).put(`/api/interventions/${id}`).send({ note: "Richiamare" }),
            ]);

            expect(responses.map((response) => response.status)).toEqual([200, 200]);
            expect(await readIntervention(id)).toMatchObject({ settlement: "paid", price: 50, note: "Richiamare" });
        }
    });

    it("lo stesso numero di fattura va a un cliente solo", async () => {
        const app = buildApp((await insertUser()).id);

        for (let round = 0; round < 5; round += 1) {
            const rows = await Promise.all(
                [1, 2].map(async () =>
                    insertIntervention({
                        customerId: (await insertCustomer()).id,
                        ...toInvoice,
                    })
                )
            );
            const invoice = { settlement: "invoiced", invoiceNumber: `F${round}`, invoiceDate: "2026-09-11" };

            const responses = await Promise.all(
                rows.map((row) => request(app).put(`/api/interventions/${row.id}`).send(invoice))
            );

            expect(responses.map((response) => response.status).sort()).toEqual([200, 400]);
        }
    });

    it("due cartelle spostate una dentro l'altra insieme non chiudono un cerchio", async () => {
        const customer = await insertCustomer();

        for (let round = 0; round < 5; round += 1) {
            const [a, b] = await db
                .insert(customerFolderTable)
                .values([
                    { customerId: customer.id, name: `A${round}` },
                    { customerId: customer.id, name: `B${round}` },
                ])
                .returning();

            const moves = await Promise.allSettled([
                updateFolder(customer.id, a.id, { parentId: b.id }),
                updateFolder(customer.id, b.id, { parentId: a.id }),
            ]);

            expect(moves.map((move) => move.status).sort()).toEqual(["fulfilled", "rejected"]);
        }
    });
});
