import { cashKindLabels, isCashIncome, isManualCashMovement } from "@/lib/cash";
import { formatContractPackage, formatContractType } from "@/lib/contracts";
import { formatCustomerName } from "@/lib/customers";
import { formatDayLabel } from "@/lib/dayLabel";
import { formatInterventionTime, formatInterventionType } from "@/lib/interventions";
import { formatPersonName } from "@/lib/people";
import { formatProviderContact } from "@/lib/providers";
import { formatDate, formatDateISO, formatEuro } from "@/lib/utils";
import type {
    CashMovementDto,
    CollaboratorDto,
    ContractDto,
    CustomerDeviceDto,
    CustomerDto,
    DeviceDto,
    InterventionDto,
    IssueDto,
    ProviderDto,
    PurchaseItemDto,
} from "@/types/dtos";
import type { ComponentType } from "react";

/**
 * Una riga d'elenco sul telefono, in al massimo tre righe di testo: il nome, e sotto le informazioni separate
 * da un punto (le parti vuote spariscono). Lo stato, il colore e le azioni restano quelli della tabella:
 * vedi `phoneCard` in `EntityTable`.
 */
export type PhoneCard = {
    title: string;
    lines: (string | null | undefined)[][];
    /** Con un numero compare il pulsante che chiama. */
    phone?: string | null;
    /** Un importo in evidenza al posto dello stato, verde se entra e rosso se esce. */
    amount?: { value: string; isIncome: boolean };
    /** Prima del titolo, dove dice che cos'è la riga (cartella, immagine, foglio di calcolo). */
    icon?: { component: ComponentType<{ className?: string }>; className: string };
};

/** «In sede», «Da remoto», «In laboratorio»: nella scheda di un intervento la parola «Intervento» è di troppo. */
export const formatInterventionTypeShort = (type: InterventionDto["type"]) => {
    const label = formatInterventionType(type).replace(/^Intervento /, "");

    return label.charAt(0).toUpperCase() + label.slice(1);
};

/** «09:00 – 10:30», «09:00» se la fine manca, niente senza orari. */
export const formatInterventionHours = (row: Pick<InterventionDto, "startTime" | "endTime">) => {
    if (!row.startTime) {
        return null;
    }

    const start = formatInterventionTime(row.startTime);

    return row.endTime ? `${start} – ${formatInterventionTime(row.endTime)}` : start;
};

const buildInterventionCard = (row: InterventionDto, withDay: boolean): PhoneCard => ({
    title: row.customer,
    lines: [
        [
            withDay ? formatDayLabel(row.interventionDate, "short") : null,
            formatInterventionHours(row),
            formatInterventionTypeShort(row.type),
        ],
        [`#${row.id}`, row.type === "lab" ? row.device : null, row.collaborator],
    ],
    phone: row.customerPhone,
});

export const interventionPhoneCard = (row: InterventionDto) => buildInterventionCard(row, true);

/** Senza il giorno, che lo dice già l'intestazione del gruppo. */
export const interventionOfDayPhoneCard = (row: InterventionDto) => buildInterventionCard(row, false);

const createdDayLabel = (row: InterventionDto) => {
    const label = formatDayLabel(formatDateISO(new Date(row.createdAt)));

    return `Creati ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
};

/**
 * L'intestazione dei gruppi per giorno. Solo quando l'elenco è in ordine di data, e sulla stessa data
 * dell'ordine: altrimenti lo stesso giorno comparirebbe più volte. L'ordine di serie è per creazione, e
 * lì l'intestazione dice «Creati oggi»: il giorno dell'intervento può essere un altro.
 */
export const interventionDayGroup = (sortKey: string | undefined): ((row: InterventionDto) => string) | undefined => {
    if (sortKey === "interventionDate") {
        return (row) => formatDayLabel(row.interventionDate);
    }

    return sortKey === "createdAt" ? createdDayLabel : undefined;
};

export const customerPhoneCard = (row: CustomerDto): PhoneCard => {
    const phone = row.phoneNumber ?? row.phoneNumberSecondary;

    return {
        title: formatCustomerName(row),
        lines: [
            [phone, row.city],
            [`#${row.id}`, row.kind === "company" ? "Azienda" : "Privato"],
        ],
        phone,
    };
};

/** Il pacchetto, o il tipo per i contratti che non ne hanno uno. */
const contractName = (row: ContractDto) => (row.assistance ? formatContractPackage(row) : formatContractType(row.type));
const contractReference = (row: ContractDto) => [`#${row.id}`, `Fino al ${formatDate(row.endDate)}`];

export const contractPhoneCard = (row: ContractDto): PhoneCard => ({
    title: row.customerName,
    lines: [[contractName(row)], contractReference(row)],
});

/** Nella scheda di un cliente il suo nome si sa già: il titolo è il contratto. */
export const customerContractPhoneCard = (row: ContractDto): PhoneCard => ({
    title: contractName(row),
    lines: [[row.providerName], contractReference(row)],
});

/** Collaboratori e tecnici esterni. */
export const personPhoneCard = (
    row: Pick<CollaboratorDto, "id" | "firstName" | "lastName" | "phoneNumber">
): PhoneCard => ({
    title: formatPersonName(row),
    lines: [[`#${row.id}`, row.phoneNumber]],
    phone: row.phoneNumber,
});

export const providerPhoneCard = (row: ProviderDto): PhoneCard => ({
    title: row.providerName,
    lines: [
        [row.firstName ? formatProviderContact(row) : null, row.email],
        [`#${row.id}`, row.phoneNumber],
    ],
    phone: row.phoneNumber,
});

export const devicePhoneCard = (row: DeviceDto): PhoneCard => ({ title: row.name, lines: [[`#${row.id}`]] });

export const issuePhoneCard = (row: IssueDto): PhoneCard => ({ title: row.description, lines: [[`#${row.id}`]] });

const timeOfDay = new Intl.DateTimeFormat("it-IT", { hour: "2-digit", minute: "2-digit" });

/** Un movimento di cassa: di chi o perché, l'importo col segno e il saldo dopo. Il giorno lo dice il gruppo. */
export const cashPhoneCard = (row: CashMovementDto): PhoneCard => {
    const isManual = isManualCashMovement(row);
    const reference = `${cashKindLabels[row.kind]}${isManual ? "" : ` #${row.interventionId ?? row.id}`}`;

    return {
        title: (isManual ? row.reason : row.customer) || reference,
        amount: {
            value: `${isCashIncome(row) ? "+" : "−"}${formatEuro(row.amount)}`,
            isIncome: isCashIncome(row),
        },
        lines: [
            [timeOfDay.format(new Date(row.occurredAt)), reference, row.createdBy],
            [`Saldo ${formatEuro(row.balance)}`, isManual ? null : row.description],
        ],
    };
};

export const cashDayGroup = (row: CashMovementDto) => formatDayLabel(formatDateISO(new Date(row.occurredAt)));

const formatShortDay = (value: string) => formatDayLabel(formatDateISO(new Date(value)), "short");

export const purchasePhoneCard = (row: PurchaseItemDto): PhoneCard => ({
    title: row.material,
    lines: [
        [row.customer, row.note],
        [
            row.removedAt ? "Tolta" : "Aggiunta",
            row.removedAt ? row.removedBy : row.createdBy,
            formatShortDay(row.removedAt ?? row.createdAt),
        ],
    ],
});

/** `withCustomer` nell'elenco di tutti i dispositivi; nella scheda del cliente il suo nome si sa già. */
const buildCustomerDeviceCard = (row: CustomerDeviceDto, withCustomer: boolean): PhoneCard => ({
    title: row.name,
    lines: [
        [withCustomer ? row.customerName : null, row.model],
        [
            row.serialNumber ? `S/N ${row.serialNumber}` : null,
            row.installDate ? `Installato il ${formatDate(row.installDate)}` : null,
        ],
        [row.note],
    ],
});

export const allCustomerDevicePhoneCard = (row: CustomerDeviceDto) => buildCustomerDeviceCard(row, true);
export const customerDevicePhoneCard = (row: CustomerDeviceDto) => buildCustomerDeviceCard(row, false);
