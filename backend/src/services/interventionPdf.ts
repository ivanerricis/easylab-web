import pdfmake from "pdfmake";
import {
    buildCustomerSummaryHeader,
    buildCustomerSummaryInfoSection,
    dualFieldRow,
    formatEuro,
    labelColumnWidth,
    loadLogoDataUrl,
    sectionBarRow,
    tableLayout,
    wrapPdfDocument,
} from "./pdf/shared";
import {
    formatInterventionPayment,
    formatInterventionStatus,
    formatInterventionType,
    type InterventionStatus,
    type InterventionType,
} from "./interventionLabels";
import type { InterventionSettlement, ReportPaymentMethod } from "../db/schema";

/** `YYYY-MM-DD` come `DD/MM/YYYY`, senza passare da `Date` e dal fuso orario. */
const formatIsoDay = (day: string) => day.split("-").reverse().join("/");

export type InterventionPrintData = {
    id: number;
    labName: string;
    labEmail: string;
    labAddress: string;
    labPhone: string;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    collaboratorName: string;
    type: InterventionType;
    status: InterventionStatus;
    /** Resta NULL finché l'intervento è solo programmato: il lavoro non è ancora stato svolto. */
    description: string | null;
    /** Valorizzato solo per gli interventi in sede o da remoto. */
    problem: string | null;
    /** Annotazioni libere: facoltative sempre, quindi la sezione può non esserci. */
    note: string | null;
    /** Facoltativo: quando manca non compare in stampa, invece di mostrare 0 €. */
    price: number | null;
    /** La chiusura (0054): in stampa compaiono solo pagamento e fattura, non le voci interne. */
    settlement: InterventionSettlement | null;
    paymentMethod: ReportPaymentMethod;
    /** Numero e data della fattura emessa: ci sono solo su un intervento fatturato. */
    invoiceNumber: string | null;
    invoiceDate: string | null;
    /** Il dispositivo su cui si è intervenuto ("Nome – Tipo – S/N xxx"): la riga compare solo se c'è. */
    deviceLine?: string | null;
    /** Obbligatoria dalla migration 0037_intervention_date_not_null: mai più null. */
    interventionDateLabel: string;
    startTime: string | null;
    endTime: string | null;
};

export type CustomerInterventionSummaryItem = {
    id: number;
    createdAtLabel: string;
    type: InterventionType;
    status: InterventionStatus;
    description: string | null;
    scheduleLabel: string | null;
    /** Facoltativo come nella ricevuta singola: niente 0 € per gli interventi senza prezzo. */
    price: number | null;
    /** Solo nel riepilogo del collaboratore, dove gli interventi sono di clienti diversi. */
    customerName?: string;
};

export type CustomerInterventionsPrintData = {
    customerId: number;
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    subjectLabel?: string;
    /** Aggiunge la colonna "Cliente": il riepilogo del collaboratore elenca clienti diversi. */
    showCustomerColumn?: boolean;
    labName: string;
    labEmail: string;
    labAddress: string;
    labPhone: string;
    rangeLabel?: string;
    interventionCount: number;
    interventions: CustomerInterventionSummaryItem[];
};

const formatTime = (value: string | null) => (value ? value.slice(0, 5) : "-");

const descriptionLabel = (type: InterventionType) =>
    type === "material_delivery" ? "Materiali consegnati" : "Assistenza effettuata";

const parseTimeToMinutes = (value: string | null) => {
    if (!value) {
        return null;
    }

    const [hours, minutes] = value.split(":").map(Number);

    if (Number.isNaN(hours) || Number.isNaN(minutes)) {
        return null;
    }

    return hours * 60 + minutes;
};

const formatHoursWorked = (startTime: string | null, endTime: string | null) => {
    const start = parseTimeToMinutes(startTime);
    const end = parseTimeToMinutes(endTime);

    if (start == null || end == null || end <= start) {
        return null;
    }

    return ((end - start) / 60).toFixed(2).replace(".", ",");
};

const buildHeader = (intervention: InterventionPrintData, logoDataUrl: string | null) => ({
    columns: [
        logoDataUrl ? { width: 56, image: logoDataUrl, fit: [52, 52] } : { width: 56, text: "" },
        {
            width: "*",
            alignment: "right",
            stack: [
                { text: intervention.labName, style: "brandName", alignment: "right" },
                {
                    text: `${intervention.labAddress}\n${intervention.labEmail}\n${intervention.labPhone}`,
                    style: "brandInfo",
                    alignment: "right",
                },
            ],
        },
    ],
    columnGap: 12,
    margin: [0, 0, 0, 12],
});

const buildCustomerSection = (intervention: InterventionPrintData) => ({
    table: {
        widths: [labelColumnWidth, "*", labelColumnWidth, "*"],
        body: [
            sectionBarRow("CLIENTE", 4),
            dualFieldRow("Cliente", intervention.customerName, "Telefono", intervention.customerPhone),
            dualFieldRow("Email", intervention.customerEmail || "-", "Collaboratore", intervention.collaboratorName),
        ],
    },
    layout: tableLayout,
    margin: [0, 0, 0, 8],
});

/**
 * Prezzo, pagamento e fattura si dispongono a coppie, una riga ogni due campi. Ciascuno compare
 * solo quando c'è: il prezzo solo se pagato in contanti o carta, il pagamento solo se l'intervento
 * è pagato o si fattura, la fattura solo se da emettere o emessa (0054). Le voci interne della
 * chiusura ("Non dovuto", "Completato (contratto)") non finiscono nel foglio per il cliente. Un campo rimasto solo prende tutta la riga.
 */
const buildPriceRows = (intervention: InterventionPrintData) => {
    const fields: [string, string][] = [];

    if (intervention.price != null) {
        fields.push(["Prezzo", formatEuro(intervention.price)]);
    }

    const payment = formatInterventionPayment(intervention.settlement, intervention.paymentMethod);

    if (payment) {
        fields.push(["Pagamento", payment]);
    }

    if (intervention.settlement === "to_invoice") {
        fields.push(["Fattura", "Da emettere"]);
    }

    if (intervention.settlement === "invoiced" && intervention.invoiceNumber && intervention.invoiceDate) {
        fields.push(["Fattura", `N. ${intervention.invoiceNumber} del ${formatIsoDay(intervention.invoiceDate)}`]);
    }

    const rows = [];

    for (let index = 0; index < fields.length; index += 2) {
        const [first, second] = [fields[index], fields[index + 1]];

        rows.push(
            second
                ? dualFieldRow(first[0], first[1], second[0], second[1])
                : [{ text: first[0], style: "label" }, { text: first[1], style: "value", colSpan: 3 }, {}, {}]
        );
    }

    return rows;
};

const buildActivitySection = (intervention: InterventionPrintData) => ({
    table: {
        widths: [labelColumnWidth, "*", labelColumnWidth, "*"],
        body: [
            sectionBarRow("REPORT ATTIVITÀ", 4),
            dualFieldRow("Codice", `#${intervention.id}`, "Data", intervention.interventionDateLabel),
            // Lo stato non compare qui: chi firma questa ricevuta sta chiudendo l'intervento in
            // quel momento, quindi lo stato è implicito nell'atto stesso della firma (a
            // differenza del RESOCONTO INTERVENTI più sotto, che riepiloga interventi diversi e
            // dove lo stato resta un'informazione utile). "Tipologia" resta sola sulla riga,
            // come già fa "Prezzo"/"Da fatturare" quando uno dei due manca.
            [
                { text: "Tipologia", style: "label" },
                { text: formatInterventionType(intervention.type), style: "value", colSpan: 3 },
                {},
                {},
            ],
            ...(intervention.deviceLine
                ? [
                      [
                          { text: "Dispositivo", style: "label" },
                          { text: intervention.deviceLine, style: "value", colSpan: 3 },
                          {},
                          {},
                      ],
                  ]
                : []),
            ...buildPriceRows(intervention),
            // Il problema riscontrato esiste solo per gli interventi in sede o da remoto.
            ...(intervention.problem
                ? [
                      [{ text: "Problema riscontrato", style: "label", colSpan: 4, margin: [0, 4, 0, 2] }, {}, {}, {}],
                      [{ text: intervention.problem, style: "value", colSpan: 4, margin: [0, 0, 0, 4] }, {}, {}, {}],
                  ]
                : []),
            [
                { text: descriptionLabel(intervention.type), style: "label", colSpan: 4, margin: [0, 4, 0, 2] },
                {},
                {},
                {},
            ],
            [{ text: intervention.description ?? "-", style: "value", colSpan: 4, margin: [0, 0, 0, 4] }, {}, {}, {}],
        ],
    },
    layout: tableLayout,
    margin: [0, 0, 0, 8],
});

const buildTechnicianHoursSection = (intervention: InterventionPrintData) => {
    if (intervention.type === "material_delivery") {
        return null;
    }

    const scheduleLabel = `${intervention.interventionDateLabel} ${formatTime(intervention.startTime)} - ${formatTime(intervention.endTime)}`;
    const hoursWorked = formatHoursWorked(intervention.startTime, intervention.endTime);

    return {
        table: {
            widths: [180, "*"],
            body: [
                sectionBarRow("ORE TECNICI", 2),
                [
                    { text: "Tecnico", style: "label" },
                    { text: "Orario", style: "label" },
                ],
                [
                    { text: intervention.collaboratorName, style: "value" },
                    { text: scheduleLabel, style: "value" },
                ],
                ...(hoursWorked
                    ? [
                          [
                              { text: "Ore lavorate", style: "label" },
                              { text: hoursWorked, style: "value" },
                          ],
                      ]
                    : []),
            ],
        },
        layout: tableLayout,
        margin: [0, 0, 0, 8],
    };
};

/**
 * Sezione a sé e non una riga dentro "REPORT ATTIVITA": le note sono di natura diversa dal
 * problema e dal lavoro svolto — accordi col cliente, promemoria — e il cliente che firma il
 * foglio deve poterle distinguere a colpo d'occhio. Quando non ci sono la sezione sparisce,
 * come già fa il problema riscontrato: una barra "NOTE" seguita dal vuoto è peggio che niente.
 */
const buildNotesSection = (intervention: InterventionPrintData) => {
    if (!intervention.note) {
        return null;
    }

    return {
        table: {
            widths: ["*"],
            body: [sectionBarRow("NOTE", 1), [{ text: intervention.note, style: "value", margin: [0, 2, 0, 2] }]],
        },
        layout: tableLayout,
        margin: [0, 0, 0, 8],
    };
};

const buildLegalNoticeSection = () => ({
    stack: [
        {
            text: "I dati del ricevente verranno trattati in base alla normativa europea UE 2016/679 del 27 aprile 2016 (GDPR).",
            style: "fineprint",
        },
        {
            text: "Si dichiara che i lavori sono stati eseguiti ed i materiali installati nel rispetto delle vigenti normative tecniche.",
            style: "fineprint",
            margin: [0, 2, 0, 0],
        },
    ],
    margin: [0, 4, 0, 0],
});

const buildSignatureBlock = (label: string) => ({
    width: 220,
    stack: [
        { text: label, style: "sectionTitle", alignment: "center", margin: [0, 0, 0, 28] },
        {
            canvas: [{ type: "line", x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 1, lineColor: "#111" }],
        },
    ],
});

// Due firme, non una: chi ha eseguito l'intervento conferma il lavoro svolto quanto il
// cliente che lo riceve. Il cliente resta più vicino al margine destro, dov'era la sua
// unica firma prima di questa modifica.
const buildSignatureSection = () => ({
    columns: [
        {
            width: "*",
            text: "",
        },
        buildSignatureBlock("Firma del tecnico"),
        buildSignatureBlock("Firma del cliente"),
    ],
    columnGap: 24,
    margin: [0, 24, 0, 0],
});

type SummaryTableCell = {
    text?: string;
    style?: string;
    colSpan?: number;
    alignment?: "left" | "center" | "right";
    italics?: boolean;
    bold?: boolean;
    fontSize?: number;
    margin?: number[];
    fillColor?: string;
};

// Una cella vuota per ogni colonna coperta da un `colSpan`, come vuole pdfmake.
const spanFillers = (count: number) => new Array<SummaryTableCell>(count).fill({});

const buildCustomerInterventionsTable = (
    interventions: CustomerInterventionSummaryItem[],
    showCustomerColumn = false
) => {
    const columnCount = showCustomerColumn ? 8 : 7;
    const body: SummaryTableCell[][] = [
        sectionBarRow("RESOCONTO INTERVENTI", columnCount),
        [
            { text: "#", style: "summaryHeader" },
            { text: "Creato il", style: "summaryHeader" },
            ...(showCustomerColumn ? [{ text: "Cliente", style: "summaryHeader" }] : []),
            { text: "Tipo", style: "summaryHeader" },
            { text: "Descrizione", style: "summaryHeader" },
            { text: "Data/Orario", style: "summaryHeader" },
            { text: "Stato", style: "summaryHeader" },
            { text: "Prezzo", style: "summaryHeader" },
        ],
    ];

    if (interventions.length === 0) {
        body.push([
            {
                text: "Nessun intervento disponibile",
                colSpan: columnCount,
                alignment: "center",
                italics: true,
                margin: [0, 8, 0, 8],
            },
            ...spanFillers(columnCount - 1),
        ]);
    } else {
        for (const intervention of interventions) {
            body.push([
                { text: String(intervention.id), alignment: "center", bold: true },
                { text: intervention.createdAtLabel, alignment: "center" },
                ...(showCustomerColumn ? [{ text: intervention.customerName ?? "-" }] : []),
                { text: formatInterventionType(intervention.type), bold: true },
                { text: intervention.description ?? "-", fontSize: 8.5 },
                { text: intervention.scheduleLabel ?? "-", alignment: "center" },
                { text: formatInterventionStatus(intervention.status), alignment: "center" },
                { text: intervention.price != null ? formatEuro(intervention.price) : "-", alignment: "right" },
            ]);
        }

        // Somma solo gli interventi con un prezzo: quelli senza (es. molte consegne
        // materiale) contano come 0, non come assenti dal totale.
        const totalAmount = interventions.reduce((sum, intervention) => sum + (intervention.price ?? 0), 0);
        body.push([
            {
                text: "Totale complessivo",
                colSpan: columnCount - 1,
                alignment: "right",
                bold: true,
                fillColor: "#F4F8FD",
            },
            ...spanFillers(columnCount - 2),
            { text: formatEuro(totalAmount), alignment: "right", bold: true, fillColor: "#F4F8FD" },
        ]);
    }

    return {
        table: {
            // Barra di sezione + intestazione colonne: entrambe si ripetono a ogni pagina.
            headerRows: 2,
            // "#" tiene un id a cinque cifre su una riga: a 22 andava a capo già dalla quarta.
            widths: showCustomerColumn ? [34, 56, 80, 70, "*", 90, 62, 56] : [34, 56, 76, "*", 100, 62, 56],
            body,
        },
        layout: tableLayout,
    };
};

export const createInterventionPdfBuffer = async (intervention: InterventionPrintData) => {
    const logoDataUrl = await loadLogoDataUrl();
    const hoursSection = buildTechnicianHoursSection(intervention);
    const notesSection = buildNotesSection(intervention);

    const documentDefinition = wrapPdfDocument(
        [
            buildHeader(intervention, logoDataUrl),
            buildCustomerSection(intervention),
            buildActivitySection(intervention),
            ...(hoursSection ? [hoursSection] : []),
            ...(notesSection ? [notesSection] : []),
            buildLegalNoticeSection(),
            buildSignatureSection(),
        ],
        [14, 14, 14, 24],
        { pageNumbers: true }
    );

    const pdfDocument = pdfmake.createPdf(documentDefinition);

    return await pdfDocument.getBuffer();
};

export const createCustomerInterventionsPdfBuffer = async (customer: CustomerInterventionsPrintData) => {
    const logoDataUrl = await loadLogoDataUrl();

    const documentDefinition = wrapPdfDocument(
        [
            buildCustomerSummaryHeader(customer, logoDataUrl, `${customer.interventionCount} interventi`),
            buildCustomerSummaryInfoSection(customer),
            buildCustomerInterventionsTable(customer.interventions, customer.showCustomerColumn),
        ],
        [14, 14, 14, 24],
        { pageNumbers: true }
    );

    const pdfDocument = pdfmake.createPdf(documentDefinition);

    return await pdfDocument.getBuffer();
};
