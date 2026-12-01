import CustomerLink from "@/components/customer-link";
import type { EntityColumn } from "@/components/entity-table";
import HoverDetailCell from "@/components/hover-detail-cell";
import {
    DateTimeValue,
    MoneyValue,
    PaymentMethodLabel,
    PhoneLink,
    YesNoValue,
    moneyColumnClassName,
} from "@/components/table-cells";
import type { ReportDto } from "@/types/dtos";
import { formatToInvoiceStatus } from "@/lib/interventions";
import { formatReportStatus } from "@/lib/reports";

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
        // Come si è pagato (stesse diciture del dialog e della scheda del report), o semplicemente
        // "No": sotto l'intestazione "Pagato" "Non pagato" ripeterebbe la parola e allarga la colonna.
        key: "paymentMethod",
        header: "Pagato",
        cardCollapsed: true,
        render: (row) => <PaymentMethodLabel method={row.paymentMethod} />,
    },
    {
        // Facoltativa e nascosta di default: la fattura è l'eccezione, e la colonna serve solo a
        // chi vuole vedere a colpo d'occhio quali report vanno fatturati.
        key: "toInvoice",
        header: "Da fatturare",
        hiddenByDefault: true,
        cardCollapsed: true,
        render: (row) => formatToInvoiceStatus(row.toInvoice),
    },
    {
        // Lo stato non era scritto da nessuna parte: lo diceva solo il colore della riga
        // (verde/rosso da reports-table.tsx), quindi l'informazione più importante della
        // pagina era invisibile a chi non distingue i due colori e spariva in stampa.
        // Stessa formulazione della scheda cliente, che questa colonna ce l'aveva già.
        key: "closed",
        header: "Stato",
        hiddenByDefault: true,
        cardSlot: "badge",
        render: (row) => formatReportStatus(row.closed),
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
