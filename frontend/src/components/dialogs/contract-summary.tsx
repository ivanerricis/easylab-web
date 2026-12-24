import {
    contractEndDate,
    contractStatusOptions,
    contractTypeOptions,
    customPackageKey,
    formatBillingPeriod,
    formatCoveredTypes,
    formatPackageHours,
    formatPackagePrice,
    formatPackagePriority,
} from "@/lib/contracts";
import type { ContractFormState } from "@/lib/contractForm";
import { formatDeviceLine } from "@/lib/customerDevices";
import { formatDate } from "@/lib/utils";
import type { ContractPackageDto } from "@/types/dtos";

type Props = {
    formValues: ContractFormState;
    selectedPackage: ContractPackageDto | null;
    /** I dispositivi che il salvataggio manderà. */
    devices: Parameters<typeof formatDeviceLine>[0][];
};

/** L'ultimo passo su telefono: tutto quello che si sta per salvare, da rileggere. */
const ContractSummary = ({ formValues, selectedPackage, devices }: Props) => {
    const isAssistance = formValues.type === "assistance";
    const isCustomPackage = formValues.package === customPackageKey;
    const endDate = contractEndDate(formValues.startDate, Number(formValues.termMonths));
    const documentLabel = formValues.status === "draft" ? "Preventivo" : "Contratto";
    const summaryRows: { label: string; value: string }[] = [
        {
            label: "Documento",
            value: `${documentLabel} · ${contractStatusOptions.find((o) => o.value === formValues.status)?.label ?? ""}`,
        },
        { label: "Cliente", value: formValues.customer || "-" },
        { label: "Fornitore", value: formValues.provider || "-" },
        {
            label: "Tipo",
            value: contractTypeOptions.find((o) => o.value === formValues.type)?.label ?? "",
        },
        {
            label: "Dispositivi",
            // Una riga per dispositivo con tipo e seriale (come nella scheda del contratto): il solo nome
            // non distingue due stampanti uguali. A capo con `whitespace-pre-line` sul valore.
            // Senza l'elenco si mostrano quelli che il salvataggio manderà.
            value: devices.map(formatDeviceLine).join("\n") || "-",
        },
        {
            label: "Periodo",
            value: endDate ? `${formatDate(formValues.startDate)} → ${formatDate(endDate)}` : "-",
        },
        ...(formValues.type === "rental"
            ? [{ label: "Fatturazione", value: formatBillingPeriod(Number(formValues.billingMonths)) }]
            : []),
        ...(isAssistance
            ? [
                  {
                      label: "Pacchetto",
                      value: selectedPackage
                          ? `${selectedPackage.name}, ${formatPackageHours(selectedPackage, Number(formValues.termMonths))}, ${formatPackagePrice(selectedPackage)}`
                          : "-",
                  },
                  ...(selectedPackage
                      ? [
                            {
                                label: "Priorità d'intervento",
                                value: formatPackagePriority(selectedPackage.priority),
                            },
                        ]
                      : []),
                  // Quello che il cliente ha davvero scelto nel pacchetto personalizzato: nel listino li
                  // decide il pacchetto, qui no e prima il riepilogo non li mostrava.
                  ...(isCustomPackage
                      ? [
                            {
                                label: "Interventi coperti",
                                value: formatCoveredTypes(formValues.custom.coveredTypes),
                            },
                            { label: "Tipologia", value: formValues.custom.typology.trim() || "-" },
                        ]
                      : []),
              ]
            : []),
        { label: "Note", value: formValues.note.trim() || "-" },
    ];

    return (
        <dl className="grid gap-3">
            {summaryRows.map((row) => (
                <div key={row.label} className="grid gap-0.5 border-b pb-2 last:border-b-0">
                    <dt className="text-sm text-muted-foreground">{row.label}</dt>
                    <dd className="text-base font-medium break-words whitespace-pre-line">{row.value}</dd>
                </div>
            ))}
        </dl>
    );
};

export default ContractSummary;
