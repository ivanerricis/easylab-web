import { AuthManagerError, type UserRow } from "./authUsers";
import {
    isIpLoginRateLimited,
    isKnownLoginSource,
    isLoginRateLimited,
    isUsernameLoginRateLimited,
    registerFailedAccountAttempt,
    registerSuccessfulLogin,
    reserveLoginAttempts,
} from "./loginRateLimit";
import { verifyPassword } from "./passwordHash";

const tooManyAttemptsMessage = "Troppi tentativi di accesso falliti. Riprova più tardi.";

export const assertLoginRateLimit = (key: string): void => {
    if (isLoginRateLimited(key)) {
        throw new AuthManagerError(tooManyAttemptsMessage, 429);
    }
};

export const assertIpLoginRateLimit = (ip: string): void => {
    if (isIpLoginRateLimited(ip)) {
        throw new AuthManagerError(tooManyAttemptsMessage, 429);
    }
};

/**
 * Il contatore della password al login è per coppia IP + nome utente, ed è l'unico che un
 * login riuscito azzera. Prima era per solo IP e lo azzerava *qualunque* login riuscito: chi
 * aveva un account valido poteva provare quattro password su quello dell'admin, entrare con il
 * proprio per ripartire da zero, e ricominciare all'infinito. Ora entrare con il proprio
 * account azzera soltanto il proprio contatore; sopra resta il tetto complessivo per IP
 * (`loginRateLimitMaxAttemptsPerIp`), che non si azzera mai.
 */
export const loginAttemptRateLimitKey = (subject: string, username: string) => `accesso:${username}@${subject}`;

/**
 * Il tetto sull'account da qualunque indirizzo, che i contatori per IP non danno: chi ha molti
 * indirizzi li userebbe a turno. Non vale per chi è già entrato con quell'account da lì — il
 * laboratorio, di solito — altrimenti basterebbe un attacco per chiudere fuori il titolare.
 * Il prefisso `nome:` non si confonde con un indirizzo: "n" non è una cifra esadecimale.
 */
export const usernameRateLimitKey = (username: string) => `nome:${username}`;

export const assertUsernameLoginRateLimit = (username: string, subject: string): void => {
    if (isUsernameLoginRateLimited(usernameRateLimitKey(username)) && !isKnownLoginSource(username, subject)) {
        throw new AuthManagerError(tooManyAttemptsMessage, 429);
    }
};

/**
 * Chiavi per utente, accanto a quelle per IP nello stesso limitatore. Il limite per IP da solo
 * non basta dove il bersaglio è un account preciso: chi ha la password può cambiare IP a ogni
 * giro e continuare a provare codici, e chi ha rubato una sessione può provare password
 * all'infinito sulle rotte che la richiedono di nuovo. Il prefisso `utente:` non può essere
 * scambiato per un indirizzo: "u" non è una cifra esadecimale, quindi nemmeno un IPv6.
 */
export const secondFactorRateLimitKey = (userId: number) => `utente:${userId}:secondo-fattore`;

const passwordCheckRateLimitKey = (userId: number) => `utente:${userId}:password`;

/**
 * La password richiesta di nuovo a chi è già dentro (cambio password, attivazione e
 * disattivazione della 2FA). Senza limite, una sessione rubata bastava a indovinare la
 * password a forza bruta: l'unico freno era il costo di scrypt.
 */
export const assertCurrentPassword = async (user: UserRow, password: string, errorMessage: string): Promise<void> => {
    const rateLimitKey = passwordCheckRateLimitKey(user.id);
    assertLoginRateLimit(rateLimitKey);
    // Prenotato subito, nello stesso tratto sincrono del controllo: vedi `reserveLoginAttempts`.
    const release = reserveLoginAttempts(rateLimitKey);

    try {
        if (!(await verifyPassword(password, user.passwordHash))) {
            registerFailedAccountAttempt(rateLimitKey);
            throw new AuthManagerError(errorMessage, 400);
        }

        registerSuccessfulLogin(rateLimitKey);
    } finally {
        release();
    }
};
