import { startTransition, useEffect, useState } from "react";
import { toast } from "sonner";
import { getApiErrorMessage, listCustomerDevices } from "@/lib/api";
import type { ContractDto, CustomerDeviceDto } from "@/types/dtos";

/**
 * I dispositivi fra cui scegliere quelli coperti da un contratto: quelli del cliente scelto
 * (`customerId`, `null` finché è solo testo). `contract` è il contratto in modifica.
 */
export const useContractDevices = ({
    open,
    customerId,
    contract,
}: {
    open: boolean;
    customerId: number | null;
    contract: ContractDto | null;
}) => {
    // I dispositivi caricati, e di quale cliente sono: le caselle spuntate valgono solo se il cliente
    // risolto al salvataggio è lo stesso (vedi `toSave`).
    const [customerDevices, setCustomerDevices] = useState<CustomerDeviceDto[]>([]);
    const [ownerId, setOwnerId] = useState<number | null>(null);
    // Il cliente la cui richiesta è fallita, per dirlo e riprovare (`attempt`).
    const [errorId, setErrorId] = useState<number | null>(null);
    const [attempt, setAttempt] = useState(0);
    // I dispositivi creati dal dialogo: vanno salvati anche se l'elenco del cliente non è ancora arrivato.
    const [createdDevices, setCreatedDevices] = useState<CustomerDeviceDto[]>([]);

    useEffect(() => {
        if (!open) {
            // L'elenco di un'apertura precedente non vale per la prossima: si azzera chiudendo, quando
            // nessuna richiesta è in corso.
            startTransition(() => {
                setOwnerId(null);
                setCreatedDevices([]);
            });
        }
    }, [open]);

    // Carica i dispositivi del cliente scelto. Le spunte non si toccano: quelle di un altro cliente non
    // compaiono nel suo elenco e si scartano al salvataggio, e tornando indietro si ritrovano.
    useEffect(() => {
        if (!open || customerId == null) {
            return;
        }

        const controller = new AbortController();

        startTransition(() => setErrorId(null));

        listCustomerDevices({ customerId, page: 1, pageSize: 1000, signal: controller.signal })
            .then(({ items }) => {
                // Una risposta del cliente di prima non deve toccare le caselle di quello di adesso.
                if (controller.signal.aborted) {
                    return;
                }

                setCustomerDevices(items);
                setOwnerId(customerId);
            })
            .catch((error) => {
                if (!controller.signal.aborted) {
                    setErrorId(customerId);
                    toast.error(getApiErrorMessage(error, "Impossibile caricare i dispositivi del cliente"));
                }
            });

        return () => controller.abort();
    }, [open, customerId, attempt]);

    const loaded = customerId != null && ownerId === customerId;
    const retry = () => setAttempt((n) => n + 1);

    return {
        /** L'elenco del cliente scelto, vuoto finché non è arrivato. */
        devices: loaded ? customerDevices : [],
        loaded,
        failed: customerId != null && errorId === customerId && !loaded,
        retry,

        /**
         * I dispositivi che il salvataggio manderà per quel cliente. Con il suo elenco caricato, quelli
         * spuntati. Senza, quelli che il contratto aveva già, se il cliente è il suo, più quelli creati da
         * qui: mandare un elenco vuoto li scollegherebbe tutti senza che nessuno l'abbia chiesto. Quelli
         * di un altro cliente mai.
         */
        toSave: (forCustomerId: number, selectedIds: number[]) =>
            ownerId === forCustomerId
                ? selectedIds
                      .map((id) => customerDevices.find((device) => device.id === id))
                      .filter((device) => device !== undefined)
                : [
                      ...(contract && contract.customerId === forCustomerId ? contract.devices : []),
                      ...createdDevices.filter((device) => device.customerId === forCustomerId),
                  ],

        addCreated: (device: CustomerDeviceDto) => {
            setCreatedDevices((previous) => [...previous, device]);

            // Con l'elenco non ancora arrivato si richiede da capo: la risposta in corso è di prima
            // della creazione e toglierebbe la spunta al nuovo dispositivo.
            if (loaded) {
                setCustomerDevices((previous) => [...previous, device]);
            } else {
                retry();
            }
        },
    };
};
