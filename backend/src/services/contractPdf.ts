import pdfmake from "pdfmake";
import {
    buildCustomerSummaryHeader,
    buildCustomerSummaryInfoSection,
    dualFieldRow,
    labelColumnWidth,
    loadLogoDataUrl,
    sectionBarRow,
    tableLayout,
    wrapPdfDocument,
    type CustomerSummaryHeaderData,
} from "./pdf/shared";
import type { ContractStatus, ContractType } from "../db/schema";
import { resolvePackage, type AssistancePackageRow, type AssistancePeriod } from "./assistancePackages";
import {
    formatContractStatus,
    formatContractType,
    formatIncludedHours,
    formatPackagePrice,
} from "./contractLabels";

/**
 * "Preventivo" è un contratto in bozza: non ancora accettato dal cliente. Ogni altro stato
 * (attivo, annullato, scaduto) è un "Contratto".
 */
export type ContractDocumentKind = "quote" | "contract";

export type ContractPrintData = {
    id: number;
    kind: ContractDocumentKind;
    /** Lo stato effettivo (compreso `expired`). */
    status: ContractStatus;
    issuedAtLabel: string;
    customerName: string;
    customerPhone: string | null;
    customerEmail: string | null;
    customerCity: string | null;
    providerName: string;
    /** Il logo del fornitore (data URL), nell'intestazione; `null` per i fornitori nati senza. */
    providerLogoDataUrl: string | null;
    providerContact: string | null;
    providerEmail: string;
    providerPhone: string;
    type: ContractType;
    /** Una riga per dispositivo coperto ("Nome – Tipo – S/N xxx"); vuoto = la riga non compare. */
    devices: string[];
    termLabel: string;
    /** "ogni 3 mesi": solo per i noleggi; `null` per l'assistenza. */
    billingLabel: string | null;
    startDateLabel: string;
    endDateLabel: string;
    note: string | null;
    /** Solo per i contratti di assistenza. */
    assistance: {
        period: AssistancePeriod;
        packageName: string;
        /** "20 ore al mese", "80 ore in 12 mesi" oppure "ore illimitate". */
        includedHoursLabel: string;
        /** Pacchetto senza monte ore (firewall): cambia la nota sotto la tabella. */
        unlimitedHours?: boolean;
        /** "400,00 € al mese + IVA" oppure "1.600,00 € + IVA". */
        priceLabel: string;
        /** "1 (massima)", "2", ... */
        priorityLabel: string;
        typology: string;
        coveredInterventionTypes: string[];
    } | null;
    /**
     * Vuoto = la sezione del riepilogo ore non compare. Mensile: `usageLabel` è la percentuale del
     * mese. Supporto: `usageLabel` è null e `cumulativeLabel` il totale ore fino a quel mese.
     */
    monthlyHours: {
        monthLabel: string;
        usedHoursLabel: string;
        usageLabel: string | null;
        cumulativeLabel: string | null;
    }[];
};

const brandColor = "#2A75B9";
const alertColor = "#B3261E";

const buildHeader = (contract: ContractPrintData, logoDataUrl: string | null) => ({
    columns: [
        {
            width: "*",
            columns: [
                logoDataUrl ? { width: 56, image: logoDataUrl, fit: [52, 52] } : { width: 56, text: "" },
                {
                    width: "*",
                    stack: [
                        // L'intestazione appartiene al fornitore: nome, referente, email e telefono, senza indirizzo.
                        { text: contract.providerName, style: "brandName" },
                        {
                            text: [contract.providerContact, contract.providerEmail, contract.providerPhone]
                                .filter(Boolean)
                                .join("\n"),
                            style: "brandInfo",
                        },
                    ],
                },
            ],
        },
        {
            width: "auto",
            table: {
                widths: [140],
                body: [
                    [
                        {
                            stack: [
                                {
                                    text: `${contract.kind === "quote" ? "Preventivo" : "Contratto"} #${contract.id}`,
                                    style: "metaTitle",
                                    alignment: "right",
                                },
                                { text: `Emesso il ${contract.issuedAtLabel}`, style: "metaDate", alignment: "right" },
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
    margin: [0, 0, 0, 10],
});

/** Riga ben visibile sotto l'intestazione per un contratto annullato o scaduto. */
const buildStatusBanner = (contract: ContractPrintData) => {
    if (contract.kind !== "contract" || (contract.status !== "cancelled" && contract.status !== "expired")) {
        return null;
    }

    return {
        text: contract.status === "cancelled" ? "CONTRATTO ANNULLATO" : "CONTRATTO SCADUTO",
        bold: true,
        fontSize: 14,
        color: alertColor,
        alignment: "center",
        margin: [0, 0, 0, 10],
    };
};

const singleValueRow = (label: string, value: string) => [
    { text: label, style: "label" },
    { text: value, style: "value", colSpan: 3 },
    {},
    {},
];

const buildCustomerSection = (contract: ContractPrintData) => ({
    table: {
        widths: [labelColumnWidth, "*", labelColumnWidth, "*"],
        body: [
            sectionBarRow("CLIENTE", 4),
            dualFieldRow("Cliente", contract.customerName, "Telefono", contract.customerPhone || "-"),
            dualFieldRow("Email", contract.customerEmail || "-", "Città", contract.customerCity || "-"),
        ],
    },
    layout: tableLayout,
    margin: [0, 0, 0, 8],
});

const buildProviderSection = (contract: ContractPrintData) => ({
    table: {
        widths: [labelColumnWidth, "*", labelColumnWidth, "*"],
        body: [
            sectionBarRow("FORNITORE", 4),
            dualFieldRow("Fornitore", contract.providerName, "Referente", contract.providerContact || "-"),
            dualFieldRow("Email", contract.providerEmail, "Telefono", contract.providerPhone),
        ],
    },
    layout: tableLayout,
    margin: [0, 0, 0, 8],
});

const buildContractDataSection = (contract: ContractPrintData) => {
    const isQuote = contract.kind === "quote";

    return {
        table: {
            widths: [labelColumnWidth, "*", labelColumnWidth, "*"],
            body: [
                sectionBarRow(isQuote ? "DATI DEL PREVENTIVO" : "DATI DEL CONTRATTO", 4),
                dualFieldRow("Codice", `#${contract.id}`, "Tipo", formatContractType(contract.type)),
                ...(contract.devices.length > 0
                    ? [
                          singleValueRow(
                              contract.devices.length === 1 ? "Dispositivo" : "Dispositivi",
                              contract.devices.join("\n")
                          ),
                      ]
                    : []),
                isQuote
                    ? dualFieldRow("Decorrenza", contract.startDateLabel, "Durata", contract.termLabel)
                    : dualFieldRow("Stato", formatContractStatus(contract.status), "Durata", contract.termLabel),
                ...(contract.billingLabel ? [singleValueRow("Fatturazione", contract.billingLabel)] : []),
                ...(isQuote
                    ? []
                    : [singleValueRow("Validità", `dal ${contract.startDateLabel} al ${contract.endDateLabel}`)]),
            ],
        },
        layout: tableLayout,
        margin: [0, 0, 0, 8],
    };
};

const buildAssistanceSection = (contract: ContractPrintData) => {
    if (!contract.assistance) {
        return null;
    }

    const {
        period,
        packageName,
        includedHoursLabel,
        unlimitedHours,
        priceLabel,
        priorityLabel,
        typology,
        coveredInterventionTypes,
    } = contract.assistance;

    return {
        table: {
            widths: [labelColumnWidth, "*", labelColumnWidth, "*"],
            body: [
                sectionBarRow("PACCHETTO DI ASSISTENZA", 4),
                dualFieldRow("Pacchetto", packageName, "Ore incluse", includedHoursLabel),
                dualFieldRow("Prezzo", priceLabel, "Priorità d'intervento", priorityLabel),
                singleValueRow("Tipologia", typology),
                singleValueRow("Copre", coveredInterventionTypes.join(", ") || "-"),
                [
                    {
                        text: unlimitedHours
                            ? "Gli interventi coperti dal pacchetto non hanno limite di ore per tutta la durata del contratto (12 mesi)"
                            : period === "contract"
                              ? "Le ore valgono per tutta la durata del contratto (12 mesi)"
                              : "Le ore valgono per mese di calendario e non si riportano al mese successivo",
                        style: "fineprint",
                        colSpan: 4,
                    },
                    {},
                    {},
                    {},
                ],
            ],
        },
        layout: tableLayout,
        margin: [0, 0, 0, 8],
    };
};

const buildHoursSection = (contract: ContractPrintData) => {
    // Un preventivo non ha storico: la rotta non lo passa, ma il documento non dipende da questo.
    if (contract.kind === "quote" || contract.monthlyHours.length === 0) {
        return null;
    }

    const includedLabel = contract.assistance?.includedHoursLabel ?? "-";

    // Supporto: ore sull'intero contratto, quindi niente percentuale mensile ma il totale cumulato.
    if (contract.assistance?.period === "contract") {
        return {
            table: {
                headerRows: 2,
                widths: ["*", 110, 110, 100],
                body: [
                    sectionBarRow("RIEPILOGO ORE", 4),
                    [
                        { text: "Mese", style: "summaryHeader" },
                        { text: "Ore usate nel mese", style: "summaryHeader", alignment: "right" },
                        { text: "Totale ore usate", style: "summaryHeader", alignment: "right" },
                        { text: "Ore incluse", style: "summaryHeader", alignment: "right" },
                    ],
                    ...contract.monthlyHours.map((entry) => [
                        { text: entry.monthLabel },
                        { text: entry.usedHoursLabel, alignment: "right" },
                        { text: entry.cumulativeLabel ?? "-", alignment: "right" },
                        { text: includedLabel, alignment: "right" },
                    ]),
                ],
            },
            layout: tableLayout,
            margin: [0, 0, 0, 8],
        };
    }

    return {
        table: {
            // Barra di sezione + intestazione colonne: si ripetono a ogni pagina.
            headerRows: 2,
            widths: ["*", 90, 100, 70],
            body: [
                sectionBarRow("RIEPILOGO ORE", 4),
                [
                    { text: "Mese", style: "summaryHeader" },
                    { text: "Ore usate", style: "summaryHeader", alignment: "right" },
                    { text: "Ore incluse", style: "summaryHeader", alignment: "right" },
                    { text: "Utilizzo", style: "summaryHeader", alignment: "right" },
                ],
                ...contract.monthlyHours.map((entry) => [
                    { text: entry.monthLabel },
                    { text: entry.usedHoursLabel, alignment: "right" },
                    { text: includedLabel, alignment: "right" },
                    { text: entry.usageLabel ?? "-", alignment: "right" },
                ]),
            ],
        },
        layout: tableLayout,
        margin: [0, 0, 0, 8],
    };
};

const buildNotesSection = (contract: ContractPrintData) => {
    if (!contract.note) {
        return null;
    }

    return {
        table: {
            widths: ["*"],
            body: [sectionBarRow("NOTE", 1), [{ text: contract.note, style: "value", margin: [0, 2, 0, 2] }]],
        },
        layout: tableLayout,
        margin: [0, 0, 0, 8],
    };
};

const buildLegalNoticeSection = (contract: ContractPrintData) => ({
    stack: [
        {
            text: "I dati del cliente verranno trattati in base alla normativa europea UE 2016/679 del 27 aprile 2016 (GDPR).",
            style: "fineprint",
        },
        ...(contract.kind === "quote"
            ? [
                  {
                      text: "Il presente documento è un preventivo e non costituisce contratto fino all'accettazione.",
                      style: "fineprint",
                      margin: [0, 2, 0, 0],
                  },
              ]
            : []),
    ],
    margin: [0, 4, 0, 0],
});

// Copia di quella di interventionPdf.ts, che non la esporta: i due documenti possono divergere.
const buildSignatureBlock = (label: string) => ({
    width: 220,
    stack: [
        { text: label, style: "sectionTitle", alignment: "center", margin: [0, 0, 0, 28] },
        {
            canvas: [{ type: "line", x1: 0, y1: 0, x2: 220, y2: 0, lineWidth: 1, lineColor: "#111" }],
        },
    ],
});

const buildSignatureSection = (contract: ContractPrintData) => {
    const isQuote = contract.kind === "quote";

    return {
        columns: [
            { width: "*", text: "" },
            buildSignatureBlock(isQuote ? "Per il laboratorio" : "Firma del laboratorio"),
            buildSignatureBlock(isQuote ? "Per accettazione (il cliente)" : "Firma del cliente"),
        ],
        columnGap: 24,
        margin: [0, 24, 0, 0],
        // Le firme non si spezzano fra due pagine.
        unbreakable: true,
    };
};

export const createContractPdfBuffer = async (contract: ContractPrintData) => {
    const logoDataUrl = contract.providerLogoDataUrl;
    const banner = buildStatusBanner(contract);
    const assistanceSection = buildAssistanceSection(contract);
    const hoursSection = buildHoursSection(contract);
    const notesSection = buildNotesSection(contract);

    const documentDefinition = wrapPdfDocument(
        [
            buildHeader(contract, logoDataUrl),
            ...(banner ? [banner] : []),
            buildCustomerSection(contract),
            buildProviderSection(contract),
            buildContractDataSection(contract),
            ...(assistanceSection ? [assistanceSection] : []),
            ...(hoursSection ? [hoursSection] : []),
            ...(notesSection ? [notesSection] : []),
            buildLegalNoticeSection(contract),
            buildSignatureSection(contract),
        ],
        [14, 14, 14, 24],
        { pageNumbers: true, watermark: contract.kind === "quote" ? "PREVENTIVO" : undefined }
    );

    const pdfDocument = pdfmake.createPdf(documentDefinition);

    return await pdfDocument.getBuffer();
};

export type CustomerContractSummaryItem = {
    id: number;
    type: ContractType;
    /** Lo stato effettivo (compreso `expired`). */
    status: ContractStatus;
    providerName: string;
    /** Nel resoconto di un fornitore la colonna è il cliente, non il fornitore (sempre lo stesso). */
    customerName: string;
    /** Una riga per dispositivo coperto ("Nome – Tipo – S/N xxx"); vuoto = "-". */
    devices: string[];
    /** Solo per i contratti di assistenza. */
    /** I dati personalizzati servono solo al pacchetto `custom`. */
    assistance:
        | (Pick<AssistancePackageRow, "package" | "includedHours" | "priceCents"> &
              Partial<Omit<AssistancePackageRow, "package" | "includedHours" | "priceCents">>)
        | null;
    /** La durata, per «in N mesi» del pacchetto personalizzato; senza, 12. */
    termMonths?: number;
    startDateLabel: string;
    /** La data di fine esclusiva, come la mostra la pagina ("Data fine"). */
    endDateLabel: string;
};

export type CustomerContractsPrintData = CustomerSummaryHeaderData & {
    contractCount: number;
    /** Già nell'ordine di stampa: dal più recente. */
    contracts: CustomerContractSummaryItem[];
    /**
     * Il logo in testa al resoconto, come nei PDF dei singoli contratti: quello del fornitore nel
     * suo resoconto. Se manca (cliente, o fornitore senza logo) si usa quello del laboratorio.
     */
    logoDataUrl?: string | null;
};

// Una bozza è un preventivo: lo si dice, perché nell'elenco non c'è altro a distinguerla.
const formatSummaryStatus = (status: ContractStatus) =>
    status === "draft" ? `${formatContractStatus(status)} (preventivo)` : formatContractStatus(status);

const formatPackage = ({ assistance, termMonths }: CustomerContractSummaryItem) => {
    if (!assistance) {
        return "-";
    }

    const { name, period, includedHours, priceCents } = resolvePackage({
        customPriority: null,
        customTypology: null,
        customCoveredTypes: null,
        ...assistance,
    });

    return `${name} - ${formatIncludedHours(includedHours, period, termMonths)} - ${formatPackagePrice(priceCents, period)}`;
};

const statusSummaryOrder: [ContractStatus, string, string][] = [
    ["active", "attivo", "attivi"],
    ["draft", "bozza", "bozze"],
    ["expired", "scaduto", "scaduti"],
    ["cancelled", "annullato", "annullati"],
];

/** "2 attivi, 1 bozza": solo gli stati presenti. */
const buildStatusSummary = (contracts: CustomerContractSummaryItem[]) =>
    statusSummaryOrder
        .map(([status, singular, plural]) => {
            const count = contracts.filter((contract) => contract.status === status).length;

            return count === 0 ? null : `${count} ${count === 1 ? singular : plural}`;
        })
        .filter((part): part is string => part !== null)
        .join(", ");

const summaryColumnCount = 8;

/**
 * La tabella dei contratti, per il resoconto di un cliente o di un fornitore: la quarta colonna
 * è l'altra parte del contratto (il fornitore per il cliente, il cliente per il fornitore).
 */
const buildContractsSummaryTable = (contracts: CustomerContractSummaryItem[], isProviderSummary: boolean) => {
    const counterpart = (contract: CustomerContractSummaryItem) =>
        isProviderSummary ? contract.customerName : contract.providerName;
    const body: object[][] = [
        sectionBarRow("RESOCONTO CONTRATTI", summaryColumnCount),
        [
            "ID",
            "Tipo",
            "Stato",
            isProviderSummary ? "Cliente" : "Fornitore",
            "Dispositivo",
            "Pacchetto",
            "Inizio",
            "Fine",
        ].map((text) => ({
            text,
            style: "summaryHeader",
        })),
    ];

    if (contracts.length === 0) {
        body.push([
            {
                text: "Nessun contratto",
                colSpan: summaryColumnCount,
                alignment: "center",
                italics: true,
                margin: [0, 8, 0, 8],
            },
            ...new Array<object>(summaryColumnCount - 1).fill({}),
        ]);
    } else {
        for (const contract of contracts) {
            body.push([
                { text: String(contract.id), alignment: "center", bold: true },
                { text: formatContractType(contract.type) },
                { text: formatSummaryStatus(contract.status) },
                { text: counterpart(contract) },
                { text: contract.devices.length > 0 ? contract.devices.join("\n") : "-", bold: true },
                { text: formatPackage(contract), fontSize: 8.5 },
                { text: contract.startDateLabel, alignment: "center" },
                { text: contract.endDateLabel, alignment: "center" },
            ]);
        }
    }

    return {
        table: {
            // Barra di sezione + intestazione colonne: si ripetono a ogni pagina.
            headerRows: 2,
            widths: [28, 52, 62, 70, "*", 86, 54, 54],
            body,
        },
        layout: tableLayout,
    };
};

export const createCustomerContractsPdfBuffer = async (customer: CustomerContractsPrintData) => {
    const logoDataUrl = customer.logoDataUrl || (await loadLogoDataUrl());
    const statusSummary = buildStatusSummary(customer.contracts);

    const documentDefinition = wrapPdfDocument([
        buildCustomerSummaryHeader(
            customer,
            logoDataUrl,
            customer.contractCount === 1 ? "1 contratto" : `${customer.contractCount} contratti`
        ),
        buildCustomerSummaryInfoSection(customer),
        { text: "Contratti", style: "sectionTitle", margin: [0, 0, 0, 2] },
        ...(statusSummary ? [{ text: statusSummary, style: "fineprint", margin: [0, 0, 0, 4] }] : []),
        buildContractsSummaryTable(customer.contracts, customer.subjectLabel === "Fornitore"),
    ]);

    return await pdfmake.createPdf(documentDefinition).getBuffer();
};
