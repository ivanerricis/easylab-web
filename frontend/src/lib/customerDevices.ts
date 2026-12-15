import type { CustomerDeviceType, LinkedDeviceDto } from "@/types/dtos";
import { Copy, HardDrive, Laptop, Monitor, Printer, Receipt, Server, ShieldCheck, type LucideIcon } from "lucide-react";

/** I tipi di dispositivo del cliente, nell'ordine in cui compaiono nei select. */
export const customerDeviceTypeOptions: { value: CustomerDeviceType; label: string }[] = [
    { value: "pc_desktop", label: "PC Desktop" },
    { value: "notebook", label: "Notebook" },
    { value: "server", label: "Server" },
    { value: "nas", label: "NAS" },
    { value: "printer", label: "Stampante" },
    { value: "copier", label: "Fotocopiatrice" },
    { value: "firewall", label: "Firewall" },
    { value: "cash_register", label: "Registratore di cassa" },
];

export const customerDeviceTypeLabels = Object.fromEntries(
    customerDeviceTypeOptions.map(({ value, label }) => [value, label])
) as Record<CustomerDeviceType, string>;

/** L'icona di ogni categoria, per l'elenco di tutti i dispositivi dei clienti. */
export const customerDeviceTypeIcons: Record<CustomerDeviceType, LucideIcon> = {
    pc_desktop: Monitor,
    notebook: Laptop,
    server: Server,
    nas: HardDrive,
    printer: Printer,
    copier: Copy,
    firewall: ShieldCheck,
    cash_register: Receipt,
};

/** "Nome – Tipo – S/N xxx" (senza seriale "Nome – Tipo"): come un dispositivo compare in una riga di testo. */
export const formatDeviceLine = ({
    name,
    type,
    serialNumber,
}: Pick<LinkedDeviceDto, "name" | "type" | "serialNumber">) =>
    `${name} – ${customerDeviceTypeLabels[type]}${serialNumber ? ` – S/N ${serialNumber}` : ""}`;

/**
 * Il dettaglio grigio accanto al nome nel menu dell'intervento: il tipo solo se dice qualcosa in più
 * del nome ("Server – Server" ripeteva la stessa parola) e il seriale se c'è. Vuoto se non resta niente.
 */
export const formatDeviceDetail = ({
    name,
    type,
    serialNumber,
}: Pick<LinkedDeviceDto, "name" | "type" | "serialNumber">) => {
    const typeLabel = customerDeviceTypeLabels[type];
    const parts = [
        typeLabel.trim().toLowerCase() === name.trim().toLowerCase() ? null : typeLabel,
        serialNumber ? `S/N ${serialNumber}` : null,
    ];

    return parts.filter((part) => part != null).join(" · ");
};
