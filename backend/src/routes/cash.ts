import { z } from "zod";
import { describeSubject } from "../middleware/auditContext";
import {
    createManualCashMovement,
    deleteManualCashMovement,
    findMissingReportIds,
    getCashMovementById,
    getCashSummary,
    listCashMovements,
    updateManualCashMovement,
    type CashItem,
} from "../db/queries/cashMovement";
import { cashMovementKinds } from "../db/schema";
import { getAppTimeZone, getLabConfig } from "../config/lab";
import { createCashPdfBuffer, type CashPrintRow } from "../services/cashPdf";
import { buildDateRangeLabel, formatDateTimeLabel } from "./formatting";
import { createCrudRouter, listQuerySchema, printRangeQuerySchema } from "./crudRouter";
import { summaryRowLimit } from "./summaryPrint";
import { validate } from "./validation";

const maxRefIds = 50;

// Importo in euro con al massimo due decimali, convertito in centesimi (è come si salva). Il tetto
// sta largo sotto il limite dell'intero a 32 bit in centesimi (21,4 milioni di euro).
const amountCentsSchema = z
    .number()
    .positive()
    .max(10_000_000)
    .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, {
        message: "L'importo può avere al massimo due decimali",
    })
    .transform((value) => Math.round(value * 100));

const manualKindSchema = z.enum(["deposit", "withdrawal"]);
const reasonSchema = z.string().trim().min(1, "La motivazione è obbligatoria").max(1000);
// Data e ora con il fuso (quello che manda `toISOString()`): assente = adesso.
const occurredAtSchema = z.iso.datetime({ offset: true }).transform((value) => new Date(value));

const cashCreateBodySchema = z
    .object({
        kind: manualKindSchema,
        amount: amountCentsSchema,
        reason: reasonSchema,
        occurredAt: occurredAtSchema.optional(),
    })
    .strict()
    .transform(({ amount, ...rest }) => ({ ...rest, amountCents: amount }));

// Nella modifica un campo assente non si tocca.
const cashUpdateBodySchema = z
    .object({
        kind: manualKindSchema.optional(),
        amount: amountCentsSchema.optional(),
        reason: reasonSchema.optional(),
        occurredAt: occurredAtSchema.optional(),
    })
    .strict()
    .refine((value) => Object.keys(value).length > 0, {
        message: "È necessario specificare almeno un campo",
    })
    .transform(({ amount, ...rest }) => ({ ...rest, ...(amount !== undefined ? { amountCents: amount } : {}) }));

const cashListQuerySchema = listQuerySchema.extend({
    kind: z.enum(cashMovementKinds).optional(),
    ...printRangeQuerySchema.shape,
});

const reportRefsQuerySchema = z.object({
    ids: z
        .string()
        .regex(/^(\d+(,\d+)*)?$/, "Elenco di numeri non valido")
        .transform((value) => (value === "" ? [] : value.split(",").map(Number)))
        .refine((ids) => ids.length <= maxRefIds, { message: `Al massimo ${maxRefIds} numeri per volta` }),
});

const kindLabels: Record<CashItem["kind"], string> = {
    report: "Report",
    intervention: "Intervento",
    deposit: "Aggiunta",
    withdrawal: "Prelievo",
};

/** La riga del resoconto PDF: i movimenti automatici dicono da dove vengono, quelli manuali il perché. */
const toPrintRow = (item: CashItem, timeZone: string): CashPrintRow => {
    // "#12 Cliente – descrizione", senza trattini orfani quando manca una delle parti.
    const origin = (label: string) =>
        [[label, item.customer].filter(Boolean).join(" "), item.description].filter(Boolean).join(" – ");
    const text =
        item.kind === "report"
            ? origin(`#${item.reportId}`)
            : item.kind === "intervention"
              ? origin(`Intervento #${item.interventionId}`)
              : (item.reason ?? "");

    return {
        occurredAtLabel: formatDateTimeLabel(item.occurredAt, timeZone),
        kindLabel: kindLabels[item.kind],
        text,
        createdBy: item.createdBy ?? "",
        income: item.kind === "withdrawal" ? null : item.amount,
        expense: item.kind === "withdrawal" ? item.amount : null,
        balance: item.balance,
    };
};

const cashRouter = createCrudRouter({
    audit: {
        noun: "movimento di cassa",
        describe: (row: CashItem) => describeSubject(row.id, kindLabels[row.kind], `${row.amount.toFixed(2)} €`),
    },
    notFoundMessage: "Movimento non trovato",
    createBodySchema: cashCreateBodySchema,
    updateBodySchema: cashUpdateBodySchema,
    listQuerySchema: cashListQuerySchema,
    queries: {
        list: async (params: z.infer<typeof cashListQuerySchema>) =>
            listCashMovements({ ...params, timeZone: await getAppTimeZone() }),
        getById: getCashMovementById,
        // `req.user` c'è sempre: la rotta sta dietro `requireAuth` (app.ts).
        create: (data, req) =>
            createManualCashMovement(data as Parameters<typeof createManualCashMovement>[0], req.user!.id),
        update: (id, data) => updateManualCashMovement(id, data as Parameters<typeof updateManualCashMovement>[1]),
        remove: deleteManualCashMovement,
    },
    // Prima di `/:id`: «summary», «report-refs» e «print» sono percorsi letterali.
    extraRoutes: (router) => {
        router.get("/summary", validate({ query: printRangeQuerySchema }), async (req, res) => {
            const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string };

            res.json(await getCashSummary({ dateFrom, dateTo, timeZone: await getAppTimeZone() }));
        });

        // Il controllo dal vivo dei `#numero` nel dialogo: quali non sono un report.
        router.get("/report-refs", validate({ query: reportRefsQuerySchema }), async (req, res) => {
            const { ids } = req.query as unknown as { ids: number[] };

            res.json({ missing: await findMissingReportIds(ids) });
        });

        router.get("/print", validate({ query: printRangeQuerySchema }), async (req, res) => {
            const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string };
            const lab = await getLabConfig();
            const [summary, result] = await Promise.all([
                getCashSummary({ dateFrom, dateTo, timeZone: lab.timeZone }),
                listCashMovements({
                    dateFrom,
                    dateTo,
                    timeZone: lab.timeZone,
                    sortOrder: "asc",
                    unpaginatedLimit: summaryRowLimit,
                }),
            ]);
            // Senza `page` la lista è sempre un array: il ramo `items` serve solo al tipo.
            const movements = Array.isArray(result) ? result : result.items;

            const pdfBuffer = await createCashPdfBuffer({
                labName: lab.labName,
                labEmail: lab.labEmail,
                labAddress: lab.labAddress,
                labPhone: lab.labPhone,
                rangeLabel: buildDateRangeLabel(dateFrom, dateTo),
                openingBalance: summary.openingBalance,
                closingBalance: summary.closingBalance,
                totals: summary.totals,
                rows: movements.map((item) => toPrintRow(item, lab.timeZone)),
            });

            res.setHeader("Content-Type", "application/pdf");
            res.setHeader("Content-Disposition", "inline; filename=resoconto-cassa.pdf");
            res.send(pdfBuffer);
        });
    },
});

export default cashRouter;
