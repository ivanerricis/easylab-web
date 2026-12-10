import CustomerLink from "@/components/customer-link";
import type { EntityColumn } from "@/components/entity-table";
import HoverDetailCell from "@/components/hover-detail-cell";
import { DateTimeValue, MoneyValue, PhoneLink, YesNoValue, moneyColumnClassName } from "@/components/table-cells";
import type { ReportDto } from "@/types/dtos";
import { formatInterventionPayment, formatInvoiceLine } from "@/lib/interventionStates";
import { formatReportStatus, reportStateOf } from "@/lib/reports";

// Le proprietà di `EntityColumn` (ordinamento, visibilità), con la chiave ristretta ai campi
// di questa entità.
export type ReportColumn = Omit<EntityColumn<ReportDto>, "key"> & {
    key: keyof ReportDto | "actions";
};

export const reportColumns: ReportColumn[] = [
    {
        key: "id",
        header: "ID",
        render: (row) => row.id,
    },
    {
        key: "customer",
        header: "Cliente",
        sortKey: "customer",
        hideable: false,
        cardSlot: "title",
        render: (row) => <CustomerLink customerId={row.customerId} name={row.customer} tone="inherit" />,
    },
    {
        key: "customerPhone",
        header: "Telefono",
        render: (row) => row.customerPhone ?? "-",
        cardRender: (row) => <PhoneLink value={row.customerPhone} />,
    },
    {
        key: "device",
        header: "Dispositivo",
        render: (row) => row.device,
    },
    {
        key: "issue",
        header: "Difetto",
        cardSlot: "wide",
        render: (row) => <HoverDetailCell text={row.issue} detail={row.issueDescription} />,
    },
    {
        key: "password",
        header: "Password",
        cardCollapsed: true,
        render: (row) => row.password ?? "-",
    },
    {
        key: "dataBackup",
        header: "Backup dati",
        cardCollapsed: true,
        render: (row) => <YesNoValue value={row.dataBackup} />,
    },
    {
        key: "charger",
        header: "Alimentatore",
        cardCollapsed: true,
        render: (row) => <YesNoValue value={row.charger} />,
    },
    {
        key: "totalPrice",
        header: "Prezzo totale",
        cardCollapsed: true,
        className: moneyColumnClassName,
        render: (row) => <MoneyValue value={row.totalPrice} />,
    },
    {
        // Come si è pagato, solo dove conta (Pagato, Da fatturare, Fatturato): con le stesse diciture
        // della scheda del report e del PDF. Vuoto negli altri stati.
        key: "paymentMethod",
        header: "Pagamento",
        cardCollapsed: true,
        render: (row) => formatInterventionPayment(reportStateOf(row), row.paymentMethod) || "-",
    },
    {
        // Facoltativa e nascosta di default: la fattura emessa è l'eccezione, e la colonna serve solo
        // a chi vuole vedere a colpo d'occhio quali report sono stati fatturati e con che numero.
        key: "invoiceNumber",
        header: "Fattura",
        hiddenByDefault: true,
        cardCollapsed: true,
        render: (row) =>
            row.invoiceNumber && row.invoiceDate ? formatInvoiceLine(row.invoiceNumber, row.invoiceDate) : "-",
    },
    {
        // Lo stato non era scritto da nessuna parte: lo diceva solo il colore della riga, quindi
        // l'informazione più importante della pagina era invisibile a chi non distingue i colori e
        // spariva in stampa. Stessa formulazione della scheda cliente.
        key: "settlement",
        header: "Stato",
        hiddenByDefault: true,
        cardSlot: "badge",
        render: (row) => formatReportStatus(reportStateOf(row)),
    },
    {
        key: "createdAt",
        header: "Creato il",
        cardCollapsed: true,
        sortKey: "createdAt",
        defaultSortDirection: "desc",
        render: (row) => <DateTimeValue value={row.createdAt} />,
    },
    {
        key: "actions",
        header: "Azioni",
        className: "text-right",
        render: () => null,
    },
];
