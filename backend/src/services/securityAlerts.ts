import { sendAlertEmail } from "./alertEmail";
import { getCompanySettings } from "./companyManager";
import { recordNotification } from "./notificationManager";

/**
 * Gli avvisi sugli account: notifica in app e email all'indirizzo degli avvisi. Un'unica casella e
 * non una per utente, che non ha un'email: il messaggio dice sempre di chi si parla.
 */

type AlertedUser = { id: number; username: string };

/**
 * Dopo quanti codici sbagliati si avvisa: uno o due sono errori di battitura. Resta sotto il blocco
 * (cinque), così l'avviso arriva anche se chi prova si ferma prima.
 */
export const secondFactorAlertThreshold = 3;

const notifySecurityEvent = async (event: {
    dedupeKey: string;
    severity: "info" | "warning";
    title: string;
    message: string;
}): Promise<void> => {
    await recordNotification({ ...event, link: "/settings?section=security" });

    // Senza await: l'operazione non aspetta il server di posta. L'errore resta nei log.
    void (async () => {
        const { name } = await getCompanySettings();
        await sendAlertEmail({ subject: `${event.title} - ${name}`, text: `${event.message}\n\nEasyLab, ${name}` });
    })().catch((error: unknown) => {
        console.error("Invio email di avviso di sicurezza non riuscito:", error);
    });
};

/** Chi arriva al secondo fattore ha già scritto la password giusta: se non è l'utente, la password è nota. */
export const alertSecondFactorErrors = (user: AlertedUser) =>
    notifySecurityEvent({
        dedupeKey: `two-factor-errors:${user.id}`,
        severity: "warning",
        title: "Codici di verifica sbagliati più volte",
        message:
            `Per l'utente "${user.username}" sono stati inseriti ${secondFactorAlertThreshold} codici di verifica ` +
            "sbagliati dopo la password corretta. Se non è stato l'utente, qualcuno conosce la sua password: va cambiata subito.",
    });

export const alertPasswordChanged = (user: AlertedUser, by: "user" | "admin") =>
    notifySecurityEvent({
        dedupeKey: `password-changed:${user.id}`,
        severity: "info",
        title: by === "admin" ? "Password rigenerata" : "Password cambiata",
        message:
            by === "admin"
                ? `Un amministratore ha rigenerato la password dell'utente "${user.username}".`
                : `La password dell'utente "${user.username}" è stata cambiata dal suo account. Se non è stato l'utente, va rigenerata dalla gestione utenti.`,
    });

export const alertTwoFactorDisabled = (user: AlertedUser, by: "user" | "admin") =>
    notifySecurityEvent({
        dedupeKey: `two-factor-disabled:${user.id}`,
        severity: "warning",
        title: "Verifica in due passaggi disattivata",
        message:
            by === "admin"
                ? `Un amministratore ha disattivato la verifica in due passaggi dell'utente "${user.username}".`
                : `La verifica in due passaggi dell'utente "${user.username}" è stata disattivata dal suo account.`,
    });
