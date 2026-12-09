import pdfmake from "pdfmake";
import { formatEuro, loadLogoDataUrl, sectionBarRow, tableLayout, wrapPdfDocument } from "./pdf/shared";

/** Una riga del resoconto: i testi sono già pronti (data nel fuso del laboratorio, descrizione). */
export type CashPrintRow = {
    occurredAtLabel: string;
    kindLabel: string;
    /** Report e intervento: "#12 Cliente – descrizione"; aggiunta e prelievo: la motivazione. */
    text: string;
    createdBy: string;
    /** Entrata (report, intervento, aggiunta) o uscita (prelievo): una sola delle due, in euro. */
    income: number | null;
    expense: number | null;
    /** Il saldo dopo questo movimento. */
    balance: number;
};

export type CashPrintData = {
    labName: string;
    labEmail: string;
    labAddress: string;
    labPhone: string;
    rangeLabel?: string;
    openingBalance: number;
    closingBalance: number;
    totals: {
        report: { amount: number; count: number };
        intervention: { amount: number; count: number };
        deposit: { amount: number; count: number };
        withdrawal: { amount: number; count: number };
    };
    rows: CashPrintRow[];
};

const brandColor = "#2A75B9";

const buildHeader = (data: CashPrintData, logoDataUrl: string | null) => ({
    columns: [
        {
            width: "*",
            columns: [
                ...(logoDataUrl
                    ? [{ width: 56, image: logoDataUrl, fit: [52, 52], margin: [0, 0, 0, 0] }]
                    : [{ width: 56, text: "" }]),
                {
                    width: "*",
                    stack: [
                        { text: data.labName, style: "brandName" },
                        { text: `${data.labAddress}\n${data.labEmail}\n${data.labPhone}`, style: "brandInfo" },
                    ],
                },
            ],
        },
        {
            width: "auto",
            table: {
                widths: [170],
                body: [
                    [
                        {
                            stack: [
                                { text: "Resoconto di cassa", style: "metaTitle", alignment: "right" },
                                ...(data.rangeLabel
                                    ? [{ text: data.rangeLabel, style: "metaDate", alignment: "right" as const }]
                                    : []),
                                {
                                    text: `${data.rows.length} ${data.rows.length === 1 ? "movimento" : "movimenti"}`,
                                    style: "metaDate",
                                    alignment: "right",
                                },
                            ],
                        },
                    ],
                ],
            },
            layout: {
                hLineWidth: () => 1,
                vLineWidth: () => 1,
                hLineColor: () => brandColor,
                vLineColor: () => brandColor,
                paddingLeft: () => 8,
                paddingRight: () => 8,
                paddingTop: () => 4,
                paddingBottom: () => 4,
            },
        },
    ],
    columnGap: 12,
    margin: [0, 0, 0, 8],
});

/**
 * Il riquadro dei numeri del periodo. Le entrate sono report + interventi + aggiunte (con il
 * dettaglio), le uscite i soli prelievi: saldo iniziale + entrate − uscite = saldo finale.
 */
const buildSummarySection = ({ openingBalance, closingBalance, totals }: CashPrintData) => {
    const income = totals.report.amount + totals.intervention.amount + totals.deposit.amount;
    const valueCell = (amount: number) => ({ text: formatEuro(amount), style: "value", alignment: "right" as const });

    return {
        table: {
            widths: ["*", 110],
            body: [
                sectionBarRow("RIEPILOGO", 2),
                [{ text: "Saldo iniziale", style: "label" }, valueCell(openingBalance)],
                [
                    {
                        stack: [
                            { text: "Entrate", style: "label" },
                            {
                                text:
                                    `report ${formatEuro(totals.report.amount)}, ` +
                                    `interventi ${formatEuro(totals.intervention.amount)}, ` +
                                    `aggiunte ${formatEuro(totals.deposit.amount)}`,
                                style: "label",
                            },
                        ],
                    },
                    valueCell(income),
                ],
                [{ text: "Uscite (prelievi)", style: "label" }, valueCell(totals.withdrawal.amount)],
                [{ text: "Saldo finale", style: "label" }, valueCell(closingBalance)],
            ],
        },
        layout: tableLayout,
        margin: [0, 0, 0, 8],
    };
};

const headerCell = (text: string, alignment: "left" | "right" = "left") => ({
    text,
    style: "summaryHeader",
    fillColor: "#E7ECF3",
    alignment,
});

const amountCell = (amount: number | null, bold = false) => ({
    text: amount == null ? "" : formatEuro(amount),
    alignment: "right" as const,
    fontSize: 8.5,
    ...(bold ? { bold: true } : {}),
});

const textCell = (text: string, bold = false) => ({ text, fontSize: 8.5, ...(bold ? { bold: true } : {}) });

const buildMovementsTable = ({ rows, totals, closingBalance }: CashPrintData) => {
    const income = totals.report.amount + totals.intervention.amount + totals.deposit.amount;
    const columnCount = 7;

    return {
        table: {
            headerRows: 2,
            // Una riga non si spezza fra due pagine: la descrizione può essere lunga.
            dontBreakRows: true,
            widths: [58, 48, "*", 50, 54, 54, 58],
            body: [
                sectionBarRow("MOVIMENTI", columnCount),
                [
                    headerCell("Data"),
                    headerCell("Tipo"),
                    headerCell("Descrizione / motivazione"),
                    headerCell("Da"),
                    headerCell("Entrata", "right"),
                    headerCell("Uscita", "right"),
                    headerCell("Saldo", "right"),
                ],
                ...(rows.length === 0
                    ? [
                          [
                              {
                                  text: "Nessun movimento nel periodo",
                                  fontSize: 8.5,
                                  italics: true,
                                  colSpan: columnCount,
                              },
                              ...new Array(columnCount - 1).fill({}),
                          ],
                      ]
                    : rows.map((row) => [
                          textCell(row.occurredAtLabel),
                          textCell(row.kindLabel),
                          textCell(row.text),
                          textCell(row.createdBy),
                          amountCell(row.income),
                          amountCell(row.expense),
                          amountCell(row.balance),
                      ])),
                [
                    { text: "Totale periodo", fontSize: 8.5, bold: true, colSpan: 4 },
                    {},
                    {},
                    {},
                    amountCell(income, true),
                    amountCell(totals.withdrawal.amount, true),
                    amountCell(closingBalance, true),
                ],
            ],
        },
        layout: tableLayout,
    };
};

/** Il resoconto di cassa del periodo: senza spazi per le firme, è un riepilogo da archiviare. */
export const createCashPdfBuffer = async (data: CashPrintData) => {
    const logoDataUrl = await loadLogoDataUrl();

    // Il margine inferiore più alto contiene il numero di pagina (vedi `wrapPdfDocument`).
    const documentDefinition = wrapPdfDocument(
        [buildHeader(data, logoDataUrl), buildSummarySection(data), buildMovementsTable(data)],
        [14, 14, 14, 30],
        { pageNumbers: true }
    );

    return await pdfmake.createPdf(documentDefinition).getBuffer();
};
