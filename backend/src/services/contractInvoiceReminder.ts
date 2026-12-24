import { getAlertContext } from "../db/queries/assistanceHours";
import {
    getContractPackageName,
    claimInvoiceReminder,
    listActiveAssistanceContracts,
    listSentInvoiceReminderKeys,
    markInvoiceReminderSent,
} from "../db/queries/contractInvoiceReminder";
import { currentLocalDay } from "../db/queries/timeZone";
import { getAppTimeZone, getLabConfig } from "../config/lab";
import { isEmailConfigured, sendEmail } from "./emailManager";
import { formatDay } from "./interventionEmail";
import { recordNotification } from "./notificationManager";
import { createHourlyScheduler } from "./periodicScheduler";

/**
 * Il promemoria di fatturazione dei contratti di assistenza: 15 giorni dopo l'inizio del
 * contratto, e poi ogni anno alla stessa data, il fornitore riceve un'email che ricorda di
 * fatturare l'anno di contratto che comincia. Se l'email non è configurata o l'invio fallisce,
 * il promemoria resta in app come notifica, come per i noleggi (`rentalBilling.ts`).
 */

/** Quanti giorni dopo l'anniversario dell'inizio parte il promemoria. */
export const invoiceReminderLeadDays = 15;

const pad = (value: number) => String(value).padStart(2, "0");

const isLeapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * Il giorno (YYYY-MM-DD) `years` anni dopo `day`. Chi inizia il 29 febbraio ha l'anniversario il
 * 28 febbraio negli anni non bisestili (come `+ interval '1 year'` di Postgres) e il 29 in
 * quelli bisestili. Si conta sempre dall'inizio, non anno su anno: nessuna deriva.
 */
export const addYears = (day: string, years: number) => {
    const [year, month, date] = day.split("-").map(Number);
    const target = year + years;
    const clamped = month === 2 && date === 29 && !isLeapYear(target) ? 28 : date;

    return `${target}-${pad(month)}-${pad(clamped)}`;
};

const addDays = (day: string, days: number) => {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
};

export type InvoiceYear = {
    /** L'anniversario dell'inizio: il primo giorno dell'anno da fatturare (YYYY-MM-DD). */
    periodStart: string;
    /** L'ultimo giorno dell'anno da fatturare: il giorno prima del prossimo anniversario o, se prima, della fine del contratto. */
    periodEnd: string;
    /** `false` per il primo anno (l'inizio del contratto), `true` per i rinnovi. */
    isRenewal: boolean;
};

/**
 * L'anno di contratto da ricordare oggi: l'ultimo anniversario `start + k anni` (k = 0, 1, …)
 * la cui scadenza `anniversario + 15 giorni` è arrivata (`<= today`), purché l'anniversario sia
 * prima della fine del contratto. Gli anni più vecchi non si ricordano mai: un contratto
 * inserito oggi con inizio tre anni fa riceve un solo promemoria, per l'anno in corso.
 * Prima del quindicesimo giorno non c'è nulla (`null`). `endDate` è la data di fine
 * (esclusa, il contratto è scaduto da quel giorno).
 */
export const latestInvoiceYear = (startDate: string, endDate: string | null, today: string): InvoiceYear | null => {
    let latest: InvoiceYear | null = null;

    for (let k = 0; ; k += 1) {
        const anniversary = addYears(startDate, k);

        if (endDate !== null && anniversary >= endDate) {
            break;
        }

        if (addDays(anniversary, invoiceReminderLeadDays) > today) {
            break;
        }

        const nextAnniversary = addYears(startDate, k + 1);
        const periodEnd = addDays(endDate !== null && endDate < nextAnniversary ? endDate : nextAnniversary, -1);

        latest = { periodStart: anniversary, periodEnd, isRenewal: k > 0 };
    }

    return latest;
};

export const buildContractInvoiceContent = (input: {
    contractId: number;
    labName: string;
    customerName: string;
    packageName: string | null;
    periodStart: string;
    periodEnd: string;
    isRenewal: boolean;
}) => {
    const from = formatDay(input.periodStart);
    const to = formatDay(input.periodEnd);
    const contract = `contratto di assistenza n. ${input.contractId}${input.packageName ? ` (pacchetto ${input.packageName})` : ""} di ${input.customerName}`;
    const subject = `Fattura contratto di assistenza - ${input.customerName}`;
    const text = [
        "Buongiorno,",
        `le ricordiamo che il ${contract} ${input.isRenewal ? `si è rinnovato il ${from}` : `è iniziato il ${from}`} e va fatturato.`,
        `Il periodo da fatturare va dal ${from} al ${to}.`,
        `Cordiali saluti,\n${input.labName}`,
    ].join("\n\n");

    return {
        subject,
        text,
        title: `Fattura contratto di assistenza: ${input.customerName}`,
        message: `Contratto n. ${input.contractId}${input.packageName ? ` (${input.packageName})` : ""}: da fatturare il periodo dal ${from} al ${to}.`,
    };
};

type ReminderDue = InvoiceYear & { contractId: number };

/** Avvisa il fornitore e dice se il promemoria è concluso; come `notifyDue`, non lancia mai. */
const notifyReminder = async (reminder: ReminderDue): Promise<boolean> => {
    try {
        const context = await getAlertContext(reminder.contractId);

        // Senza contesto non c'è nessuno da avvisare: concluso, o si ritenterebbe per sempre.
        if (!context) {
            return true;
        }

        const { labName } = await getLabConfig();
        const content = buildContractInvoiceContent({
            ...reminder,
            labName,
            customerName: context.customerName ?? "",
            packageName: await getContractPackageName(reminder.contractId),
        });
        const recordInApp = (failure: string) =>
            recordNotification({
                dedupeKey: `contract-invoice-${reminder.contractId}-${reminder.periodStart}`,
                severity: "warning",
                title: content.title,
                message: `${content.message} Email al fornitore ${context.providerName} non inviata: ${failure}.`,
                link: `/contracts/${reminder.contractId}`,
            });

        if (!(await isEmailConfigured())) {
            return await recordInApp("invio email non configurato");
        }

        try {
            await sendEmail({
                kind: "provider",
                link: `/contracts/${reminder.contractId}`,
                to: context.providerEmail,
                subject: content.subject,
                text: content.text,
            });
        } catch (error) {
            console.error("Impossibile inviare il promemoria di fatturazione del contratto:", error);
            return await recordInApp("invio non riuscito");
        }

        return true;
    } catch (error) {
        console.error("Impossibile notificare la fatturazione del contratto:", error);
        return false;
    }
};

/**
 * Manda i promemoria dovuti e non ancora mandati. "Oggi" è il giorno del laboratorio; `now` si
 * può passare nei test. Restituisce quanti promemoria ha concluso, e chiama `onFailure` per ognuno
 * che resta da ritentare.
 */
export const checkContractInvoiceReminders = async (now = new Date(), onFailure = () => {}): Promise<number> => {
    const today = currentLocalDay(await getAppTimeZone(), now);
    const contracts = await listActiveAssistanceContracts(today);
    const sent = await listSentInvoiceReminderKeys();
    let notified = 0;

    for (const contract of contracts) {
        const year = latestInvoiceYear(contract.startDate, contract.endDate, today);

        if (!year || sent.has(`${contract.contractId}|${year.periodStart}`)) {
            continue;
        }

        // Prima la presa in carico, poi l'email: solo chi la ottiene avvisa.
        if (!(await claimInvoiceReminder(contract.contractId, year.periodStart))) {
            continue;
        }

        if (!(await notifyReminder({ ...year, contractId: contract.contractId }))) {
            onFailure();
            continue;
        }

        notified += 1;

        try {
            await markInvoiceReminderSent(contract.contractId, year.periodStart);
        } catch (error) {
            // Caso raro: l'email è partita ma la riga resta aperta, quindi può ripartire.
            console.error("Impossibile chiudere il promemoria di fatturazione:", error);
            onFailure();
        }
    }

    return notified;
};

const scheduler = createHourlyScheduler(
    "contract-invoices",
    "controllo promemoria fatturazione contratti",
    (onFailure) => checkContractInvoiceReminders(new Date(), onFailure)
);

/** Ogni ora, e subito all'avvio: un promemoria scaduto a server spento parte alla ripartenza. */
export const startContractInvoiceReminderScheduler = scheduler.start;

export const stopContractInvoiceReminderScheduler = scheduler.stop;
