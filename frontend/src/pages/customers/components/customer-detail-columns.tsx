import type { EntityColumn } from "@/components/entity-table";
import HoverDetailCell from "@/components/hover-detail-cell";
import { formatInterventionCardStatus, formatInterventionState, formatInterventionType } from "@/lib/interventions";
import { DateTimeValue } from "@/components/table-cells";
import type { InterventionDto } from "@/types/dtos";
import InterventionSchedule from "@/components/intervention-schedule";

/**
 * Colonne della tabella degli interventi nella scheda cliente.
 *
 * Stesse colonne della scheda collaboratore, meno quelle che qui ripeterebbero il cliente
 * (nome e telefono stanno già nella scheda dati in alto). In un file a parte per lo stesso
 * motivo di `collaborator-detail-columns`: `EntityTable` ricorda le larghezze per chiave di
 * colonna, e l'array non va ricreato a ogni render. Gli interventi in laboratorio mostrano anche
 * dispositivo e difetto.
 */
export const customerInterventionColumns: EntityColumn<InterventionDto>[] = [
    {
        key: "id",
        header: "ID",
        render: (row) => row.id,
    },
    {
        key: "collaborator",
        header: "Collaboratore",
        render: (row) => row.collaborator ?? "-",
    },
    {
        key: "type",
        header: "Tipo",
        cardSlot: "title",
        render: (row) => (
            <HoverDetailCell
                text={formatInterventionType(row.type)}
                detail={
                    row.type === "lab" ? [row.device, row.issue].filter(Boolean).join(" · ") || null : row.description
                }
            />
        ),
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
