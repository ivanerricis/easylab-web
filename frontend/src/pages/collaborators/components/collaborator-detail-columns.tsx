import CustomerLink from "@/components/customer-link";
import type { EntityCardSlot } from "@/components/entity-card-list";
import HoverDetailCell from "@/components/hover-detail-cell";
import { formatInterventionCardStatus, formatInterventionState, formatInterventionType } from "@/lib/interventions";
import { DateTimeValue, PhoneLink } from "@/components/table-cells";
import type { InterventionDto, ReportDto } from "@/types/dtos";
import type { ReactNode } from "react";
import { formatReportStatus, reportStateOf } from "@/lib/reports";
import InterventionSchedule from "@/components/intervention-schedule";

/**
 * Colonne delle due tabelle della scheda collaboratore.
 *
 * Stanno in un file a parte, come per gli elenchi principali, perché `EntityTable` misura e
 * ricorda le larghezze per `tableKey` e chiave di colonna: definirle dentro la pagina
 * significherebbe ricrearne l'array a ogni render, e con esso l'elenco delle chiavi da cui
 * dipende la misurazione.
 */
export type CollaboratorReportColumn = {
    key: keyof ReportDto | "actions";
    header: string;
    className?: string;
    render: (row: ReportDto) => ReactNode;
    cardRender?: (row: ReportDto) => ReactNode;
    cardSlot?: EntityCardSlot;
    hiddenByDefault?: boolean;
};

export type CollaboratorInterventionColumn = {
    key: keyof InterventionDto | "actions" | "schedule";
    header: string;
    className?: string;
    render: (row: InterventionDto) => ReactNode;
    cardRender?: (row: InterventionDto) => ReactNode;
    cardSlot?: EntityCardSlot;
    hiddenByDefault?: boolean;
};

export const collaboratorReportColumns: CollaboratorReportColumn[] = [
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
        // Lo stato in parole e non solo nel colore della riga: stessa scelta dell'elenco
        // report, per chi non distingue verde e rosso.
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
];

export const collaboratorInterventionColumns: CollaboratorInterventionColumn[] = [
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
        key: "type",
        header: "Tipo",
        render: (row) => <HoverDetailCell text={formatInterventionType(row.type)} detail={row.description} />,
    },
    {
        key: "schedule",
        header: "Data/Orario",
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
        cardSlot: "badge",
        render: (row) => formatInterventionState(row),
        cardRender: (row) => formatInterventionCardStatus(row),
    },
    {
        key: "createdAt",
        header: "Creato il",
        render: (row) => <DateTimeValue value={row.createdAt} />,
    },
];
