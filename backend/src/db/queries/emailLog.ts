import { count, desc, eq, getTableColumns, lt, sql } from "drizzle-orm";
import { db } from "../index";
import { emailLogTable, type EmailKind } from "../schema";

type EmailLogInsert = {
    kind: EmailKind;
    recipient: string;
    subject: string;
    body: string | null;
    error: string | null;
    link: string | null;
};

export const insertEmailLog = (data: EmailLogInsert) => db.insert(emailLogTable).values(data);

const retentionMs = 90 * 24 * 60 * 60 * 1000;

/** Toglie le voci di oltre 90 giorni. `now` si può passare nei test. */
export const deleteExpiredEmailLog = (now = new Date()) =>
    db.delete(emailLogTable).where(lt(emailLogTable.sentAt, new Date(now.getTime() - retentionMs)));

const { body, ...listColumns } = getTableColumns(emailLogTable);

/** Le più recenti in cima. Il testo non esce: all'interfaccia basta sapere se c'è, per «Reinvia». */
export const listEmailLog = async ({ page, pageSize }: { page: number; pageSize: number }) => {
    const [items, [{ totalItems }]] = await Promise.all([
        db
            .select({ ...listColumns, canResend: sql<boolean>`${body} IS NOT NULL` })
            .from(emailLogTable)
            .orderBy(desc(emailLogTable.sentAt), desc(emailLogTable.id))
            .limit(pageSize)
            .offset((page - 1) * pageSize),
        db.select({ totalItems: count() }).from(emailLogTable),
    ]);

    return { items, totalItems };
};

export const getEmailLogById = (id: number) => db.select().from(emailLogTable).where(eq(emailLogTable.id, id));
