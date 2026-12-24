import { recordJobRun, type HourlyJobKey } from "./jobStatus";

/**
 * Lo scheletro degli scheduler orari degli avvisi (noleggi, promemoria di fatturazione): un
 * controllo subito all'avvio, perché una scadenza arrivata a server spento si avvisa alla
 * ripartenza, poi uno ogni ora. Il controllo non deve mai lanciare: gli errori finiscono nel log.
 * Un avviso fallito non ferma gli altri e non fa lanciare il controllo: lo dice con `onFailure`,
 * altrimenti il giro risulterebbe riuscito.
 */
const checkIntervalMs = 60 * 60 * 1000;

export const createHourlyScheduler = (
    key: HourlyJobKey,
    label: string,
    check: (onFailure: () => void) => Promise<unknown>
) => {
    let timer: NodeJS.Timeout | null = null;

    const run = async () => {
        try {
            let failures = 0;

            await check(() => {
                failures += 1;
            });
            recordJobRun(
                key,
                failures > 0 ? new Error(`Avvisi non riusciti: ${failures}. Si riprova in automatico.`) : undefined
            );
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
