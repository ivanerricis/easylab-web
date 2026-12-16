import type { Router } from "express";
import { listInterventions } from "../db/queries/intervention";
import type { UnpaginatedLimit } from "../db/queries/pagination";
import type { CustomerInterventionsPrintData } from "../services/interventionPdf";
import { renderPdf } from "../services/pdf/pdfPool";
import type { LabConfig } from "../config/lab";
import { idParamsSchema, printRangeQuerySchema } from "./crudRouter";
import { buildDateRangeLabel, formatDateLabel, formatScheduleLabel } from "./formatting";
import { validate } from "./validation";

/**
 * Tetto delle righe di un resoconto PDF. Il periodo è facoltativo, e senza date il resoconto di un
 * collaboratore prende tutti gli interventi che ha chiuso da quando esiste l'archivio: pdfmake li impagina
 * in modo sincrono, e per tutto quel tempo il server non risponde a nessuna postazione. Prima valeva
 * il tetto delle liste (5000 righe, troncate in silenzio con un warning nel log): un resoconto
 * incompleto senza che nessuno lo sappia. Duemila righe sono una cinquantina di pagine; oltre, la
 * richiesta si rifiuta e il messaggio chiede di restringere il periodo.
 */
export const summaryRowLimit: UnpaginatedLimit = {
    maxRows: 2000,
    onOverflow: "reject",
    tooLargeMessage: "Il resoconto supera le 2000 righe: scegli un periodo più breve e stampalo in più parti.",
};

/** L'intestazione del resoconto: chi è il soggetto, più i dati del laboratorio. */
type SummaryContext = Omit<CustomerInterventionsPrintData, "rangeLabel" | "interventionCount" | "interventions"> &
    LabConfig;

type SummaryPrintOptions = {
    /** Prefisso del nome del file: `customer-5-interventions.pdf`. */
    filePrefix: "customer" | "collaborator";
    notFoundMessage: string;
    loadContext: (id: number) => Promise<SummaryContext | null>;
    /** Il filtro della lista: gli interventi di quel cliente o collaboratore. */
    filterFor: (id: number) => { customerId: number } | { collaboratorId: number };
};

/**
 * La stampa del resoconto interventi di una scheda (dalla 0066 i laboratori sono interventi, e il
 * resoconto dei report non esiste più). Cliente e collaboratore avevano handler quasi uguali, e le
 * copie divergevano già: il nome del cliente di ogni riga arrivava solo nel resoconto del
 * collaboratore. Qui lo si passa sempre; il PDF lo mostra solo con `showCustomerColumn`.
 */
export const registerSummaryPrintRoutes = (router: Router, options: SummaryPrintOptions) => {
    const { filePrefix, notFoundMessage, loadContext, filterFor } = options;
    const validation = validate({ params: idParamsSchema, query: printRangeQuerySchema });

    const loadRequest = async (params: unknown, query: unknown) => {
        const { id } = params as { id: number };
        const { dateFrom, dateTo } = query as { dateFrom?: string; dateTo?: string };
        const context = await loadContext(id);

        return {
            id,
            context,
            rangeLabel: buildDateRangeLabel(dateFrom, dateTo),
            listParams: context
                ? { ...filterFor(id), dateFrom, dateTo, timeZone: context.timeZone, unpaginatedLimit: summaryRowLimit }
                : null,
        };
    };

    router.get("/:id/interventions/print", validation, async (req, res) => {
        const { id, context, rangeLabel, listParams } = await loadRequest(req.params, req.query);

        if (!context || !listParams) {
            res.status(404).json({ message: notFoundMessage });
            return;
        }

        const result = await listInterventions(listParams);
        const interventions = Array.isArray(result) ? result : result.items;

        const pdfBuffer = await renderPdf("customerInterventions", {
            ...context,
            rangeLabel,
            interventionCount: interventions.length,
            interventions: interventions.map((intervention) => ({
                id: intervention.id,
                createdAtLabel: formatDateLabel(intervention.createdAt, context.timeZone),
                customerName: intervention.customer,
                type: intervention.type,
                status: intervention.status,
                // Il laboratorio si descrive con dispositivo e problema (il testo scritto a mano, o il difetto).
                description:
                    intervention.type === "lab"
                        ? [intervention.device, intervention.problem?.trim() || intervention.issue]
                              .filter(Boolean)
                              .join(" - ") || intervention.description
                        : intervention.description,
                scheduleLabel: formatScheduleLabel(
                    intervention.interventionDate,
                    intervention.startTime,
                    intervention.endTime
                ),
                price: intervention.totalPrice,
            })),
        });

        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `inline; filename=${filePrefix}-${id}-interventions.pdf`);
        res.send(pdfBuffer);
    });
};
