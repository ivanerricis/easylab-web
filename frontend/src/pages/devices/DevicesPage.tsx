import { devicePhoneCard } from "@/lib/phoneCards";
import CreateDeviceDialog, { type DeviceSubmitValues } from "@/components/dialogs/create/createDeviceDialog";
import SimpleEntityPage from "@/components/simple-entity-page";
import { createDevice, deleteDevice, listDevices, updateDevice } from "@/lib/api";
import type { DeviceDto } from "@/types/dtos";
import { deviceColumns } from "./components/device-columns";

const toPayload = (values: DeviceSubmitValues) => ({ name: values.name.trim() });

const DevicesPage = () => (
    <SimpleEntityPage<DeviceDto, DeviceSubmitValues>
        title="Modelli"
        createLabel="Crea modello"
        searchPlaceholder="Cerca modello..."
        entityLabel="modello"
        tableKey="devices"
        columns={deviceColumns}
        phoneCard={devicePhoneCard}
        emptyMessage="Nessun modello disponibile."
        listRows={listDevices}
        loadErrorMessage="Impossibile caricare i modelli"
        Dialog={CreateDeviceDialog}
        onCreate={(values) => createDevice(toPayload(values))}
        onEdit={(row, values) => updateDevice(row.id, toPayload(values))}
        onDelete={(row) => deleteDevice(row.id)}
        notFoundMessage="Modello non trovato"
        deleteTitle="Elimina modello"
        deleteDescription={(row) => `Sei sicuro di voler eliminare il modello ${row.name}?`}
        deleteFallbackDescription="Sei sicuro di voler eliminare questo modello?"
        deleteSuccessMessage="Modello eliminato con successo"
        deleteErrorMessage="Impossibile eliminare il modello"
    />
);

export default DevicesPage;
