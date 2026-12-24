import { describe, expect, it } from "vitest";
import { db } from "../index";
import { emailLogTable } from "../schema";
import { deleteEmailLogBefore, getEmailLogById, insertEmailLog, listEmailLog } from "./emailLog";

const entry = (overrides: Partial<Parameters<typeof insertEmailLog>[0]> = {}) => ({
    kind: "alert" as const,
    recipient: "avvisi@example.com",
    subject: "Oggetto",
    body: "Testo" as string | null,
    error: null,
    link: null,
    ...overrides,
});

describe("registro delle email", () => {
    it("elenca le più recenti in cima, a pagine, senza il testo ma dicendo se c'è", async () => {
        await insertEmailLog(entry({ subject: "prima" }));
        await insertEmailLog(entry({ subject: "seconda", error: "Timeout" }));
        await insertEmailLog(entry({ subject: "terza", kind: "customer", body: null, link: "/interventions/4" }));

        const firstPage = await listEmailLog({ page: 1, pageSize: 2 });
        const secondPage = await listEmailLog({ page: 2, pageSize: 2 });

        expect(firstPage.totalItems).toBe(3);
        expect(firstPage.items.map((item) => item.subject)).toEqual(["terza", "seconda"]);
        expect(firstPage.items.map((item) => item.canResend)).toEqual([false, true]);
        expect(firstPage.items[0]).not.toHaveProperty("body");
        expect(secondPage.items.map((item) => item.subject)).toEqual(["prima"]);
        expect((await getEmailLogById(secondPage.items[0].id))[0].body).toBe("Testo");
    });

    it("toglie solo le voci più vecchie della soglia", async () => {
        await db.insert(emailLogTable).values([
            { ...entry({ subject: "vecchia" }), sentAt: new Date("2026-01-01T00:00:00Z") },
            { ...entry({ subject: "nuova" }), sentAt: new Date("2026-06-01T00:00:00Z") },
        ]);

        await deleteEmailLogBefore(new Date("2026-03-01T00:00:00Z"));

        expect((await listEmailLog({ page: 1, pageSize: 10 })).items.map((item) => item.subject)).toEqual(["nuova"]);
    });

    it("il database rifiuta il testo di un'email a un cliente e un tipo sconosciuto", async () => {
        await expect(insertEmailLog(entry({ kind: "customer" }))).rejects.toMatchObject({
            cause: { constraint: "email_log_customer_body_check" },
        });
        await expect(insertEmailLog(entry({ kind: "altro" as never }))).rejects.toMatchObject({
            cause: { constraint: "email_log_kind_check" },
        });
    });
});
