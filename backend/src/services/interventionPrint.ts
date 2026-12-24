import { getLabConfig } from "../config/lab";
import { getInterventionDetailById } from "../db/queries/intervention";
import { formatDateLabel, formatDayLabel, formatPhoneLabel } from "../routes/formatting";
import { formatDeviceLine } from "./customerDeviceLabels";
import { renderPdf } from "./pdf/pdfPool";

/** Le colonne piatte del dispositivo (left join) ripiegate in `customerDevice`, o `null` senza dispositivo. */
export const toInterventionDetailDto = ({
    deviceType,
    deviceName,
    deviceSerialNumber,
    deviceModel,
    ...intervention
}: Awaited<ReturnType<typeof getInterventionDetailById>>[number]) => ({
    ...intervention,
    customerDevice:
        intervention.customerDeviceId != null && deviceType && deviceName
            ? {
                  id: intervention.customerDeviceId,
                  type: deviceType,
                  name: deviceName,
                  serialNumber: deviceSerialNumber,
                  model: deviceModel,
              }
            : null,
});

export const loadInterventionPrintContext = async (id: number) => {
    const [intervention] = await getInterventionDetailById(id);

    if (!intervention) {
        return null;
    }

    const customerName = intervention.customerName ?? "";
    const collaboratorName = intervention.collaboratorName ?? "";
    const { labName, labEmail, labAddress, labPhone, timeZone } = await getLabConfig();
    const { customerDevice } = toInterventionDetailDto(intervention);
    const customerPhoneLabel = formatPhoneLabel(intervention.customerPhoneNumber, intervention.customerPhoneSecondary);

    return {
        customerName,
        customerEmail: intervention.customerEmail?.trim() || null,
        labName,
        labEmail,
        labAddress,
        labPhone,
        type: intervention.type,
        // Il giorno dell'email, come YYYY-MM-DD: sempre quello dell'intervento, obbligatorio
        // dalla migration 0037_intervention_date_not_null. Uno solo per testo e nome
        // dell'allegato, così non possono dire due giorni diversi.
        emailDay: intervention.interventionDate,
        // Il laboratorio stampa la ricevuta di accettazione (dispositivo, difetto, caselle, importo):
        // è quella che aveva il report, con gli stessi dati presi dall'intervento.
        labReceiptData:
            intervention.type === "lab"
                ? {
                      id: intervention.id,
                      labName,
                      labEmail,
                      labAddress,
                      labPhone,
                      customerName,
                      customerPhone: customerPhoneLabel,
                      deviceName: intervention.device ?? "-",
                      /**
                       * Sulla ricevuta va scritto il problema, non l'etichetta con cui il laboratorio lo
                       * archivia: il testo scritto a mano se c'è (col difetto «Altro» è l'unico che dice
                       * qualcosa), altrimenti l'etichetta del difetto, che per gli altri è già una descrizione.
                       */
                      issueDescription: intervention.problem?.trim() || intervention.issue || "-",
                      serviceDescription: intervention.description,
                      note: intervention.note ?? "-",
                      password: intervention.password ?? "-",
                      dataBackup: intervention.dataBackup,
                      charger: intervention.charger,
                      alerted: intervention.alerted,
                      paymentMethod: intervention.paymentMethod,
                      settlement: intervention.settlement,
                      invoiceNumber: intervention.invoiceNumber,
                      invoiceDate: intervention.invoiceDate,
                      totalPrice: intervention.totalPrice ?? 0,
                      createdAtLabel: formatDateLabel(intervention.created_at, timeZone),
                  }
                : null,
        pdfData: {
            id: intervention.id,
            labName,
            labEmail,
            labAddress,
            labPhone,
            customerName,
            customerPhone: customerPhoneLabel,
            customerEmail: intervention.customerEmail?.trim() || "-",
            collaboratorName,
            type: intervention.type,
            status: intervention.status,
            description: intervention.description,
            problem: intervention.problem,
            note: intervention.note,
            price: intervention.price,
            settlement: intervention.settlement,
            paymentMethod: intervention.paymentMethod,
            invoiceNumber: intervention.invoiceNumber,
            invoiceDate: intervention.invoiceDate,
            deviceLine: customerDevice ? formatDeviceLine(customerDevice) : null,
            interventionDateLabel: formatDayLabel(intervention.interventionDate),
            startTime: intervention.startTime,
            endTime: intervention.endTime,
        },
    };
};

/** Il PDF dell'intervento: la ricevuta di accettazione per il laboratorio, la scheda per gli altri. */
export const createPrintPdfBuffer = (context: NonNullable<Awaited<ReturnType<typeof loadInterventionPrintContext>>>) =>
    context.labReceiptData
        ? renderPdf("labReceipt", context.labReceiptData)
        : renderPdf("intervention", context.pdfData);
