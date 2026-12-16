import { getAppTimeZone } from "../config/lab";
import { listAllContracts } from "../db/queries/contract";
import { listDevicesOfContracts } from "../db/queries/customerDevice";
import { formatDeviceLine } from "../services/customerDeviceLabels";
import { formatDayLabel } from "./formatting";

/**
 * Le righe del resoconto PDF dei contratti, uguale per la scheda cliente
 * (`/customers/:id/contracts/print`) e per quella del fornitore (`/providers/:id/contracts/print`):
 * cambia solo chi è in testa al documento, e quello lo mette la rotta. Prima la stessa trentina
 * di righe era copiata nelle due rotte.
 */
export const loadContractsSummary = async (filter: { customerId: number } | { providerId: number }) => {
    const rows = await listAllContracts({ ...filter, timeZone: await getAppTimeZone() });
    // Dal più recente, come l'elenco dei contratti.
    const contracts = [...rows].sort((a, b) => b.id - a.id);
    const devicesByContract = await listDevicesOfContracts(contracts.map((contract) => contract.id));

    return {
        contractCount: contracts.length,
        contracts: contracts.map((contract) => ({
            id: contract.id,
            type: contract.type,
            status: contract.effectiveStatus,
            providerName: contract.providerName,
            customerName: contract.customerName ?? "-",
            devices: (devicesByContract.get(contract.id) ?? []).map(formatDeviceLine),
            assistance:
                contract.package && contract.priceCents !== null
                    ? {
                          package: contract.package,
                          includedHours: contract.includedHours,
                          priceCents: contract.priceCents,
                          customPriority: contract.customPriority,
                          customTypology: contract.customTypology,
                          customCoveredTypes: contract.customCoveredTypes,
                      }
                    : null,
            termMonths: contract.termMonths,
            startDateLabel: formatDayLabel(contract.startDate),
            endDateLabel: formatDayLabel(contract.endDate),
        })),
    };
};
