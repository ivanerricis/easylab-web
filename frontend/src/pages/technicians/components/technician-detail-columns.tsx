import CustomerLink from "@/components/customer-link";
import type { EntityColumn } from "@/components/entity-table";
import HoverDetailCell from "@/components/hover-detail-cell";
import { DateTimeValue, MoneyValue, moneyColumnClassName, PhoneLink } from "@/components/table-cells";
import type { ReportDto } from "@/types/dtos";
import { formatReportStatus, reportStateOf } from "@/lib/reports";

/**
 * Colonne della tabella nella scheda del tecnico esterno.
 *
 * La colonna che mancava è il prezzo del suo lavoro, cioè il motivo per cui di solito si apre
 * questa scheda (quanto gli si deve, per quali report). Il dato arriva già con il report
 * (`technicianPrice`), quindi non serve una richiesta in più.
 */
export const technicianReportColumns: EntityColumn<ReportDto>[] = [
    {
        key: "id",
        header: "ID",
        render: (row) => row.id,
    },
    {
        key: "customer",
        header: "Cliente",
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
        key: "technicianPrice",
        header: "Prezzo tecnico",
        className: moneyColumnClassName,
        render: (row) => <MoneyValue value={row.technicianPrice} />,
    },
    {
        key: "settlement",
        header: "Stato",
        hiddenByDefault: true,
        cardSlot: "badge",
        render: (row) => formatReportStatus(reportStateOf(row)),
    },
    {
        key: "createdAt",
        header: "Creato il",
        render: (row) => <DateTimeValue value={row.createdAt} />,
    },
    {
        key: "actions",
        header: "Azioni",
        className: "text-right",
        render: () => null,
    },
];
