import { getAlertContext } from "../db/queries/assistanceHours";
import {
    claimRentalBillingAlert,
    listDueRentalBillings,
    markRentalBillingAlertSent,
    type RentalBillingDue,
} from "../db/queries/rentalBilling";
import { currentLocalDay } from "../db/queries/timeZone";
import { getAppTimeZone, getLabConfig } from "../config/lab";
import { formatBillingPeriod } from "./contractLabels";
import { isEmailConfigured, sendEmail } from "./emailManager";
import { formatDay } from "./interventionEmail";
import { recordNotification } from "./notificationManager";
import { createHourlyScheduler } from "./periodicScheduler";

/**
 * Gli avvisi di fatturazione dei noleggi: qualche giorno prima della fine di ogni periodo di
 * fatturazione il fornitore del contratto riceve un'email (fatturazione posticipata: si fattura
 * il periodo appena trascorso). Se l'email non è configurata o l'invio fallisce, l'avviso resta
 * in app come notifica, come per le ore di assistenza (`assistanceHours.ts`).
 */

/** Quanti giorni prima della scadenza parte l'avviso. */
export const rentalBillingLeadDays = 3;

/** Il giorno prima di `day` (YYYY-MM-DD): l'ultimo giorno del periodo che scade in `day`. */
const previousDay = (day: string) => {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
};

export const buildRentalBillingContent = (
    input: RentalBillingDue & {
        labName: string;
        customerName: string;
        deviceNames: string[];
    }
) => {
    const due = formatDay(input.dueDate);
    const from = formatDay(input.periodStart);
    const to = formatDay(previousDay(input.dueDate));
    const devices = input.deviceNames.join(", ");
    const subject = `Fattura noleggio in scadenza il ${due} - ${input.customerName}`;
    const text = [
        "Buongiorno,",
        `le ricordiamo che il ${due} va emessa la fattura del contratto di noleggio di ${input.customerName}${devices ? `, per ${devices}` : ""}.`,
        `Il periodo da fatturare va dal ${from} al ${to} (fatturazione ${formatBillingPeriod(input.billingMonths)}).${input.isLast ? " È l'ultima fattura: il contratto termina il " + due + "." : ""}`,
        `Cordiali saluti,\n${input.labName}`,
    ].join("\n\n");

    return {
        subject,
        text,
        title: `Fattura noleggio il ${due}: ${input.customerName}`,
        message: `Contratto n. ${input.contractId}${devices ? ` (${devices})` : ""}: periodo dal ${from} al ${to}.`,
    };
};

/**
 * Avvisa il fornitore di una scadenza e dice se l'avviso è concluso (`false`: si ritenterà).
 * Come `notifyThreshold` delle ore, non lancia mai.
 */
const notifyDue = async (due: RentalBillingDue): Promise<boolean> => {
    try {
        const context = await getAlertContext(due.contractId);

        // Senza contesto non c'è nessuno da avvisare: concluso, o si ritenterebbe per sempre.
        if (!context) {
            return true;
        }

        const { labName } = await getLabConfig();
        const content = buildRentalBillingContent({
            ...due,
            labName,
            customerName: context.customerName ?? "",
            deviceNames: context.deviceNames,
        });
        const recordInApp = (failure: string) =>
            recordNotification({
                dedupeKey: `rental-billing-${due.contractId}-${due.dueDate}`,
                severity: "warning",
                title: content.title,
                message: `${content.message} Email al fornitore ${context.providerName} non inviata: ${failure}.`,
                link: `/contracts/${due.contractId}`,
            });

        if (!(await isEmailConfigured())) {
            return await recordInApp("invio email non configurato");
        }

        try {
            await sendEmail({
                kind: "provider",
                link: `/contracts/${due.contractId}`,
                to: context.providerEmail,
                subject: content.subject,
                text: content.text,
            });
        } catch (error) {
            console.error("Impossibile inviare l'avviso di fatturazione del noleggio:", error);
            return await recordInApp("invio non riuscito");
        }

        return true;
    } catch (error) {
        console.error("Impossibile notificare la fatturazione del noleggio:", error);
        return false;
    }
};

/**
 * Manda gli avvisi delle scadenze vicine non ancora avvisate. "Oggi" è il giorno del
 * laboratorio; `now` si può passare nei test. Restituisce quanti avvisi ha concluso, e chiama
 * `onFailure` per ognuno che resta da ritentare.
 */
export const checkRentalBillings = async (now = new Date(), onFailure = () => {}): Promise<number> => {
    const today = currentLocalDay(await getAppTimeZone(), now);
    const dues = await listDueRentalBillings(today, rentalBillingLeadDays);
    let notified = 0;

    for (const due of dues) {
        // Prima la presa in carico, poi l'email: solo chi la ottiene avvisa.
        if (!(await claimRentalBillingAlert(due.contractId, due.dueDate))) {
            continue;
        }

        if (!(await notifyDue(due))) {
            onFailure();
            continue;
        }

        notified += 1;

        try {
            await markRentalBillingAlertSent(due.contractId, due.dueDate);
        } catch (error) {
            // Caso raro: l'email è partita ma la riga resta aperta, quindi può ripartire.
            console.error("Impossibile chiudere l'avviso di fatturazione del noleggio:", error);
            onFailure();
        }
    }

    return notified;
};

const scheduler = createHourlyScheduler("rental-billing", "controllo fatturazione noleggi", (onFailure) =>
    checkRentalBillings(new Date(), onFailure)
);

/** Ogni ora, e subito all'avvio: una scadenza arrivata a server spento si avvisa alla ripartenza. */
export const startRentalBillingScheduler = scheduler.start;

export const stopRentalBillingScheduler = scheduler.stop;
