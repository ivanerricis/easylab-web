import { listCustomerDevices } from "@/lib/api";
import { isLabIntervention, type InterventionFormState } from "@/lib/interventionForm";
import type { ContractDto, CustomerDeviceDto, LinkedDeviceDto } from "@/types/dtos";
import { startTransition, useEffect, useState, type Dispatch, type SetStateAction } from "react";

type Params<T extends InterventionFormState> = {
    values: T;
    setValues: Dispatch<SetStateAction<T>>;
    /** Il cliente dell'intervento, se è già noto (in creazione: scelto dai suggerimenti). */
    customerId: number | null;
    /** I contratti collegabili (`useLinkableContracts`): i dispositivi del contratto scelto vanno in cima. */
    contractOptions: ContractDto[];
    /** Con un solo dispositivo nel contratto lo si sceglie già (creazione); in modifica un vecchio intervento resta com'è. */
    preselectSingle: boolean;
    /** Cambia a ogni apertura del dialogo (di norma `open`): azzera la memoria delle proposte già fatte. */
    resetKey: unknown;
};

export type InterventionDeviceChoice = LinkedDeviceDto & {
    /** Il dispositivo è fra quelli del contratto scelto: nel menu sta in cima. */
    inContract: boolean;
};

export type InterventionDeviceChoices = {
    /** I dispositivi del cliente, prima quelli del contratto scelto. Vuoto senza cliente o per il laboratorio. */
    choices: InterventionDeviceChoice[];
    /** I dispositivi del cliente sono arrivati: il campo può comparire, anche vuoto (per il «+»). */
    isReady: boolean;
    /** Aggiunge alla lista un dispositivo appena creato e lo sceglie. */
    addDevice: (device: CustomerDeviceDto) => void;
};

/**
 * Il campo "Dispositivo" dell'intervento: uno qualunque dei dispositivi del cliente, con o senza
 * contratto (dalla migrazione 0067); il laboratorio non ne ha, perché ha quello del catalogo.
 * Carica i dispositivi del cliente e tiene il valore coerente:
 * - cambiando cliente, un dispositivo che non è suo si toglie da solo (togliere il contratto no);
 * - con un solo dispositivo nel contratto scelto lo si propone già, una volta per contratto: se
 *   l'utente lo toglie non torna (come per il contratto stesso, vedi `CreateInterventionDialog`).
 */
export const useInterventionDeviceChoice = <T extends InterventionFormState>({
    values,
    setValues,
    customerId,
    contractOptions,
    preselectSingle,
    resetKey,
}: Params<T>): InterventionDeviceChoices => {
    const { contractId, customerDeviceId, type } = values;
    const isLab = isLabIntervention(type);
    const [loaded, setLoaded] = useState<{ customerId: number; devices: LinkedDeviceDto[] } | null>(null);
    const [preselectedFor, setPreselectedFor] = useState<string | null>(null);

    useEffect(() => {
        if (customerId == null || isLab) {
            return;
        }

        const controller = new AbortController();

        listCustomerDevices({ customerId, page: 1, pageSize: 1000, signal: controller.signal })
            .then(({ items }) => startTransition(() => setLoaded({ customerId, devices: items })))
            // Senza la lista il campo non compare: il dispositivo è facoltativo, e il resto del
            // modulo funziona lo stesso.
            .catch(() => undefined);

        return () => controller.abort();
    }, [customerId, isLab, resetKey]);

    const isReady = !isLab && customerId != null && loaded?.customerId === customerId;
    const contractDeviceIds = new Set(
        contractId === ""
            ? []
            : (contractOptions.find((contract) => String(contract.id) === contractId)?.devices ?? []).map(
                  (device) => device.id
              )
    );
    const choices: InterventionDeviceChoice[] = isReady
        ? loaded.devices
              .map((device) => ({ ...device, inContract: contractDeviceIds.has(device.id) }))
              // `sort` è stabile: dentro i due gruppi resta l'ordine per nome del server.
              .sort((left, right) => Number(right.inContract) - Number(left.inContract))
        : [];
    const isStale =
        customerDeviceId !== "" &&
        (isLab || customerId == null || (isReady && !choices.some((device) => String(device.id) === customerDeviceId)));
    const contractDevices = choices.filter((device) => device.inContract);
    const onlyContractDeviceId = contractDevices.length === 1 ? String(contractDevices[0].id) : null;

    // Alla riapertura del dialogo, o cambiando cliente, la proposta torna possibile: tornando a un
    // cliente già scelto il suo contratto risultava già proposto, e il dispositivo restava vuoto.
    useEffect(() => {
        startTransition(() => setPreselectedFor(null));
    }, [resetKey, customerId]);

    useEffect(() => {
        if (isStale) {
            startTransition(() => setValues((prev) => ({ ...prev, customerDeviceId: "" })));
            return;
        }

        if (
            preselectSingle &&
            onlyContractDeviceId != null &&
            customerDeviceId === "" &&
            contractId !== "" &&
            preselectedFor !== contractId
        ) {
            startTransition(() => {
                setValues((prev) => ({ ...prev, customerDeviceId: onlyContractDeviceId }));
                setPreselectedFor(contractId);
            });
        }
    }, [isStale, onlyContractDeviceId, customerDeviceId, contractId, preselectedFor, preselectSingle, setValues]);

    const addDevice = (device: CustomerDeviceDto) => {
        setLoaded((prev) =>
            prev && prev.customerId === device.customerId
                ? { ...prev, devices: [...prev.devices, device] }
                : { customerId: device.customerId, devices: [device] }
        );
        setValues((prev) => ({ ...prev, customerDeviceId: String(device.id) }));
    };

    return { choices, isReady, addDevice };
};
