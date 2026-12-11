import CustomerLink from "@/components/customer-link";
import type { EntityColumn } from "@/components/entity-table";
import HoverDetailCell from "@/components/hover-detail-cell";
import { DateTimeValue, MoneyValue, PhoneLink, YesNoValue, moneyColumnClassName } from "@/components/table-cells";
import { formatInterventionCardStatus, formatInterventionState, formatInterventionType } from "@/lib/interventions";
import type { InterventionDto } from "@/types/dtos";
import InterventionSchedule from "@/components/intervention-schedule";

// Le proprietà di `EntityColumn` (ordinamento, visibilità), con la chiave ristretta ai campi
// di questa entità.
export type InterventionColumn = Omit<EntityColumn<InterventionDto>, "key"> & {
    key: keyof InterventionDto | "actions" | "schedule";
};

export const interventionColumns: InterventionColumn[] = [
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
        key: "collaborator",
        header: "Collaboratore",
        // Nascosta di serie: si guarda di rado e ruba larghezza a Cliente e Tipo; si riaccende da "Colonne".
        hiddenByDefault: true,
        // Nullo solo su un intervento in laboratorio ancora aperto.
        render: (row) => row.collaborator ?? "-",
    },
    {
        key: "type",
        header: "Tipo",
        render: (row) => <HoverDetailCell text={formatInterventionType(row.type)} detail={row.description} />,
    },
    {
        key: "schedule",
        header: "Data/Orario",
        sortKey: "interventionDate",
        defaultSortDirection: "desc",
        render: (row) => (
            <InterventionSchedule
                interventionDate={row.interventionDate}
                startTime={row.startTime}
                endTime={row.endTime}
            />
        ),
    },
    {
        key: "status",
        header: "Stato",
        hiddenByDefault: true,
        sortKey: "status",
        defaultSortDirection: "desc",
        cardSlot: "badge",
        render: (row) => formatInterventionState(row),
        cardRender: (row) => formatInterventionCardStatus(row),
    },
    {
        key: "createdAt",
        header: "Creato il",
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

/**
 * Le colonne con il filtro Tipo = Laboratorio: quelle del vecchio elenco report (dispositivo, difetto,
 * password, backup, alimentatore, totale). Hanno chiavi di preferenze a parte (`interventions-lab`), perché
 * colonne nascoste, ordine e larghezze delle due viste non si mescolino.
 */
export const labInterventionColumns: InterventionColumn[] = [
    interventionColumns[0],
    interventionColumns[1],
    interventionColumns[2],
    {
        key: "device",
        header: "Dispositivo",
        render: (row) => row.device ?? "-",
    },
    {
        key: "issue",
        header: "Difetto",
        cardSlot: "wide",
        render: (row) => <HoverDetailCell text={row.issue ?? "-"} detail={row.problem} />,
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
        render: (row) => (row.totalPrice == null ? "-" : <MoneyValue value={row.totalPrice} />),
    },
    interventionColumns[3],
    { ...interventionColumns[6], hiddenByDefault: true },
    interventionColumns[7],
    interventionColumns[8],
];
