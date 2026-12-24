import { recordJobRun, type HourlyJobKey } from "./jobStatus";

/**
 * Lo scheletro degli scheduler orari degli avvisi (noleggi, promemoria di fatturazione): un
 * controllo subito all'avvio, perché una scadenza arrivata a server spento si avvisa alla
 * ripartenza, poi uno ogni ora. Il controllo non deve mai lanciare: gli errori finiscono nel log.
 */
const checkIntervalMs = 60 * 60 * 1000;

export const createHourlyScheduler = (key: HourlyJobKey, label: string, check: () => Promise<unknown>) => {
    let timer: NodeJS.Timeout | null = null;

    const run = async () => {
        try {
            await check();
            recordJobRun(key);
        } catch (error) {
            recordJobRun(key, error);
            console.error(`Errore ${label}:`, error);
        }
    };

    return {
        start: () => {
            if (timer) {
                return;
            }

            void run();

            timer = setInterval(() => {
                void run();
            }, checkIntervalMs);

            // Come gli altri scheduler: non deve tenere vivo il processo allo spegnimento.
            timer.unref();
        },
        stop: () => {
            if (!timer) {
                return;
            }

            clearInterval(timer);
            timer = null;
        },
    };
};
