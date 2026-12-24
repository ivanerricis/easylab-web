import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import QRCode from "qrcode";
import { and, asc, desc, eq, gt, isNotNull, isNull, lt, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { sessionTable, userDeviceTable, userTable } from "../db/schema";
import {
    consumeRecoveryCode,
    countUnusedRecoveryCodes,
    deleteRecoveryCodes,
    replaceRecoveryCodes,
} from "../db/queries/recoveryCode";
import {
    isIpLoginRateLimited,
    isKnownLoginSource,
    isLoginRateLimited,
    isUsernameLoginRateLimited,
    rateLimitSubject,
    registerFailedAccountAttempt,
    registerFailedLogin,
    registerSuccessfulLogin,
    reserveLoginAttempts,
    rememberLoginSource,
} from "./loginRateLimit";
import { describeUserAgent, sanitizeUserAgent } from "./deviceLabel";
import { generateCompliantPassword } from "./passwordPolicy";
import { generateRecoveryCodes, hashRecoveryCode, looksLikeRecoveryCode } from "./recoveryCodes";
import { buildOtpauthUri, generateTotpSecret, verifyTotp } from "./totp";
import {
    createTwoFactorChallenge,
    deleteTwoFactorChallenge,
    getTwoFactorChallengeUserId,
    registerFailedTwoFactorAttempt,
} from "./twoFactorChallenge";
import { decryptSecret, encryptSecret } from "./secretCrypto";
import { getCompanySettings } from "./companyManager";
import { sendAlertEmail } from "./alertEmail";
import { recordJobRun } from "./jobStatus";
import { recordNotification } from "./notificationManager";
import {
    alertPasswordChanged,
    alertSecondFactorErrors,
    alertTwoFactorDisabled,
    secondFactorAlertThreshold,
} from "./securityAlerts";
import { ApiError } from "./apiError";

const dataDir = path.join(process.cwd(), "data");
const initialAdminPasswordFilePath = path.join(dataDir, "initial-admin-password.txt");

const scryptKeyLength = 64;
const sessionTokenBytes = 32;
/**
 * La sessione scade dopo sette giorni senza richieste: ogni richiesta autenticata (al più una
 * volta ogni `sessionTouchIntervalMs`) sposta `expiresAt` in avanti di altri sette giorni. Prima
 * la scadenza era fissa dal login, e chi lavorava ogni giorno veniva buttato fuori a metà settimana.
 */
const sessionIdleDurationMs = 7 * 24 * 60 * 60 * 1000;
/**
 * Il tetto del rinnovo: una sessione non vive più di trenta giorni dal login, per quanto la si
 * usi. Senza, un cookie rubato e usato di tanto in tanto varrebbe per sempre.
 */
const sessionAbsoluteDurationMs = 30 * 24 * 60 * 60 * 1000;
const sessionCleanupIntervalMs = 60 * 60 * 1000;
/**
 * Ogni quanto si riscrive `lastSeenAt` di una sessione in uso. Aggiornarlo a ogni richiesta
 * significherebbe una scrittura per ogni lettura dell'applicazione; con cinque minuti la
 * colonna resta abbastanza precisa per distinguere una sessione viva da una abbandonata.
 */
const sessionTouchIntervalMs = 5 * 60 * 1000;
/**
 * Quante etichette di dispositivo (`describeUserAgent`) tenere per utente prima di scartare le
 * più vecchie: bastano a coprire i dispositivi reali di una persona (telefono, PC, un eventuale
 * tablet) nel tempo, senza far crescere la colonna all'infinito.
 */
const maxKnownDeviceLabels = 20;

export class AuthManagerError extends ApiError {}

export type PublicUser = {
    id: number;
    username: string;
    createdAt: string;
    mustChangePassword: boolean;
    active: boolean;
    isAdmin: boolean;
    /** Solo se la 2FA è attiva: il segreto non esce mai da qui, nemmeno verso l'admin. */
    twoFactorEnabled: boolean;
    /**
     * Come `mustChangePassword`: finché è vero l'app non apre nulla se non la configurazione
     * della 2FA. Vale per il solo admin, l'account che lancia gli aggiornamenti (codice
     * eseguito sull'host) e ripristina i backup: rubarlo significa prendersi la macchina.
     */
    twoFactorSetupRequired: boolean;
    /** Il collaboratore che è la stessa persona di questo account; `null` se non collegato. */
    collaboratorId: number | null;
};

type UserRow = typeof userTable.$inferSelect;

const hashPassword = (password: string): Promise<string> =>
    new Promise((resolve, reject) => {
        const salt = crypto.randomBytes(16).toString("hex");
        crypto.scrypt(password, salt, scryptKeyLength, (error, derivedKey) => {
            if (error) {
                reject(error);
                return;
            }
            resolve(`${salt}:${derivedKey.toString("hex")}`);
        });
    });

const verifyPassword = (password: string, storedHash: string): Promise<boolean> =>
    new Promise((resolve, reject) => {
        const [salt, hashHex] = storedHash.split(":");
        if (!salt || !hashHex) {
            resolve(false);
            return;
        }

        crypto.scrypt(password, salt, scryptKeyLength, (error, derivedKey) => {
            if (error) {
                reject(error);
                return;
            }
            const expected = Buffer.from(hashHex, "hex");
            resolve(expected.length === derivedKey.length && crypto.timingSafeEqual(expected, derivedKey));
        });
    });

const generateSessionToken = () => crypto.randomBytes(sessionTokenBytes).toString("hex");

/**
 * Il cookie contiene il token in chiaro, la tabella solo il suo sha256: chi legge il
 * database - per esempio da un archivio di backup - non ottiene credenziali riutilizzabili.
 * Basta un hash semplice, senza salt né costo di calcolo: il token è già 256 bit casuali,
 * quindi non c'è nulla da indovinare a forza bruta come per una password scelta da una
 * persona, e la ricerca deve restare una lookup su indice a ogni richiesta.
 */
const hashSessionToken = (token: string) => crypto.createHash("sha256").update(token).digest("hex");

/** Stesso ragionamento del token di sessione: in tabella solo lo sha256 dell'identificativo. */
const hashDeviceId = (deviceId: string) => crypto.createHash("sha256").update(deviceId).digest("hex");

// Hash "esca" usato quando lo username non esiste, per far girare comunque scrypt e non
// rivelare quali username esistono tramite il tempo di risposta del login.
let cachedDummyPasswordHash: Promise<string> | null = null;
const getDummyPasswordHash = (): Promise<string> => {
    if (!cachedDummyPasswordHash) {
        cachedDummyPasswordHash = hashPassword(crypto.randomBytes(32).toString("hex"));
    }
    return cachedDummyPasswordHash;
};

const toPublicUser = (
    user: {
        id: number;
        username: string;
        created_at: Date;
        mustChangePassword: boolean;
        active: boolean;
        totpConfirmedAt: Date | null;
        collaboratorId: number | null;
    },
    isAdmin: boolean
): PublicUser => ({
    id: user.id,
    username: user.username,
    createdAt: user.created_at.toISOString(),
    mustChangePassword: user.mustChangePassword,
    active: user.active,
    isAdmin,
    twoFactorEnabled: user.totpConfirmedAt !== null,
    twoFactorSetupRequired: isAdmin && user.totpConfirmedAt === null,
    collaboratorId: user.collaboratorId,
});

// L'admin è semplicemente il primo account mai registrato (id più basso): non esiste
// un campo "ruolo" separato da mantenere sincronizzato.
const getAdminUserId = async (): Promise<number | null> => {
    const rows = await db.select({ id: userTable.id }).from(userTable).orderBy(asc(userTable.id)).limit(1);
    return rows[0]?.id ?? null;
};

/**
 * `toPublicUser` più la ricerca dell'id admin, che serve a ogni chiamante che costruisce la
 * risposta per un singolo utente: era ripetuta identica in ognuno di quei punti. `listUsers`
 * resta a parte perché cerca l'id admin una sola volta per l'intera pagina, non per riga.
 */
const buildPublicUser = async (user: Parameters<typeof toPublicUser>[0]): Promise<PublicUser> => {
    const adminId = await getAdminUserId();
    return toPublicUser(user, user.id === adminId);
};

/**
 * Il file con la password generata al primo avvio serve solo finché l'admin non la sostituisce:
 * dopo è una credenziale in chiaro, per giunta scaduta, lasciata sul disco a tempo
 * indeterminato. Un errore qui non deve far fallire né l'avvio né il cambio password.
 */
const removeInitialAdminPasswordFile = async (): Promise<void> => {
    try {
        await fs.promises.rm(initialAdminPasswordFilePath, { force: true });
    } catch (error) {
        console.error("Impossibile rimuovere il file con la password admin iniziale:", error);
    }
};

export const ensureDefaultAdmin = async (): Promise<void> => {
    const [admin] = await db
        .select({ id: userTable.id, mustChangePassword: userTable.mustChangePassword })
        .from(userTable)
        .orderBy(asc(userTable.id))
        .limit(1);

    if (admin) {
        // Ripulisce anche le installazioni esistenti, dove l'admin ha cambiato la password
        // prima che il file venisse cancellato da `changeOwnPassword`.
        if (!admin.mustChangePassword) {
            await removeInitialAdminPasswordFile();
        }
        return;
    }

    const password = generateCompliantPassword();
    const passwordHash = await hashPassword(password);
    await db.insert(userTable).values({ username: "admin", passwordHash, mustChangePassword: true });

    console.log(
        [
            "============================================================",
            "Utente amministratore creato automaticamente al primo avvio:",
            "  nome utente: admin",
            `  password:    ${password}`,
            "Questa password non verrà mostrata di nuovo: cambiala dopo il primo accesso.",
            "============================================================",
        ].join("\n")
    );

    try {
        await fs.promises.mkdir(dataDir, { recursive: true });
        await fs.promises.writeFile(initialAdminPasswordFilePath, `username: admin\npassword: ${password}\n`, {
            encoding: "utf-8",
            mode: 0o600,
        });
    } catch (error) {
        console.error("Impossibile scrivere il file con la password admin iniziale:", error);
    }
};

const tooManyAttemptsMessage = "Troppi tentativi di accesso falliti. Riprova più tardi.";

const assertLoginRateLimit = (key: string): void => {
    if (isLoginRateLimited(key)) {
        throw new AuthManagerError(tooManyAttemptsMessage, 429);
    }
};

const assertIpLoginRateLimit = (ip: string): void => {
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
const loginAttemptRateLimitKey = (subject: string, username: string) => `accesso:${username}@${subject}`;

/**
 * Il tetto sull'account da qualunque indirizzo, che i contatori per IP non danno: chi ha molti
 * indirizzi li userebbe a turno. Non vale per chi è già entrato con quell'account da lì — il
 * laboratorio, di solito — altrimenti basterebbe un attacco per chiudere fuori il titolare.
 * Il prefisso `nome:` non si confonde con un indirizzo: "n" non è una cifra esadecimale.
 */
const usernameRateLimitKey = (username: string) => `nome:${username}`;

const assertUsernameLoginRateLimit = (username: string, subject: string): void => {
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
const secondFactorRateLimitKey = (userId: number) => `utente:${userId}:secondo-fattore`;
const passwordCheckRateLimitKey = (userId: number) => `utente:${userId}:password`;

/**
 * La password richiesta di nuovo a chi è già dentro (cambio password, attivazione e
 * disattivazione della 2FA). Senza limite, una sessione rubata bastava a indovinare la
 * password a forza bruta: l'unico freno era il costo di scrypt.
 */
const assertCurrentPassword = async (user: UserRow, password: string, errorMessage: string): Promise<void> => {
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

type LoginResult =
    | { status: "twoFactorRequired"; challengeId: string }
    | { status: "authenticated"; token: string; expiresAt: Date; user: PublicUser };

const parseKnownDeviceLabels = (raw: string | null | undefined): string[] => {
    if (!raw) {
        return [];
    }

    try {
        const parsed: unknown = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.filter((label): label is string => typeof label === "string") : [];
    } catch {
        return [];
    }
};

/**
 * Avvisa (notifica in-app, più l'email del laboratorio se configurata) quando l'accesso arriva
 * da un dispositivo mai visto prima per questo utente, e lo aggiunge a quelli noti.
 *
 * L'etichetta è quella di `describeUserAgent` ("Chrome su Windows"), non l'header grezzo: così
 * un aggiornamento del browser non genera un avviso a ogni accesso, solo un vero cambio di
 * browser o sistema operativo. Un'etichetta `null` (header assente o irriconoscibile) non prova
 * nulla, quindi non genera avvisi né entra fra quelle note — come già fa `session.user_agent`
 * con lo stesso header (vedi `deviceLabel.ts`).
 *
 * Un'unica email del laboratorio, non una per utente (vedi CHANGELOG): il messaggio riporta lo
 * username, altrimenti chi legge la casella condivisa non saprebbe a chi si riferisce.
 *
 * L'aggiornamento della colonna e la notifica in app restano attesi: sono scritture nel nostro
 * database, quasi istantanee. L'email no: anche con i timeout di `buildTransporter`
 * (emailManager.ts) può metterci diversi secondi, e login e creazione della sessione devono
 * restare separati dalla sorte dell'SMTP, altrimenti un server irraggiungibile lascia la
 * sessione creata ma il cookie mai arrivato al browser (vedi CHANGELOG).
 */
const notifyIfNewDevice = async (user: UserRow, label: string | null): Promise<void> => {
    if (!label) {
        return;
    }

    const knownLabels = parseKnownDeviceLabels(user.knownDeviceLabels);

    if (knownLabels.includes(label)) {
        return;
    }

    await db
        .update(userTable)
        .set({ knownDeviceLabels: JSON.stringify([...knownLabels, label].slice(-maxKnownDeviceLabels)) })
        .where(eq(userTable.id, user.id));

    await recordNotification({
        dedupeKey: `new-device-login:${user.id}:${label}`,
        severity: "info",
        title: "Accesso da un nuovo dispositivo",
        message: `L'utente "${user.username}" è entrato da un dispositivo mai visto prima (${label}).`,
        link: "/settings?section=security",
    });

    // Volutamente senza await: il login non deve aspettare l'SMTP. L'errore, se c'è, resta solo
    // nei log, come per le email di avviso dei backup.
    void sendNewDeviceEmail(user, label).catch((error) => {
        console.error("Invio email di avviso nuovo dispositivo non riuscito:", error);
    });
};

const sendNewDeviceEmail = async (user: UserRow, label: string): Promise<void> => {
    const company = await getCompanySettings();

    await sendAlertEmail({
        subject: `Nuovo accesso a EasyLab - ${company.name}`,
        text: `L'utente "${user.username}" è entrato in EasyLab, il gestionale di ${company.name}, da un dispositivo mai visto prima (${label}).`,
    });
};

/**
 * L'unico punto che scrive in `sessionTable`: i due passi del login ci arrivano da strade
 * diverse ma devono produrre esattamente la stessa sessione, cookie compreso.
 */
const createSessionForUser = async (
    user: UserRow,
    userAgent?: string | null,
    deviceId?: string | null
): Promise<LoginResult> => {
    const token = generateSessionToken();
    const expiresAt = new Date(Date.now() + sessionIdleDurationMs);
    const sanitizedUserAgent = sanitizeUserAgent(userAgent);
    // Il dispositivo si registra solo qui, all'apertura: l'header può cambiare sotto la stessa
    // sessione (un aggiornamento del browser) e riscriverlo a ogni richiesta significherebbe
    // una scrittura in più per un dato che serve solo a riconoscere chi ha fatto l'accesso.
    await db.insert(sessionTable).values({
        tokenHash: hashSessionToken(token),
        userId: user.id,
        expiresAt,
        userAgent: sanitizedUserAgent,
        deviceHash: deviceId ? hashDeviceId(deviceId) : null,
    });

    await notifyIfNewDevice(user, describeUserAgent(sanitizedUserAgent));

    return { status: "authenticated", token, expiresAt, user: await buildPublicUser(user) };
};

export const login = async (
    username: string,
    password: string,
    ip: string,
    userAgent?: string | null,
    deviceId?: string | null
): Promise<LoginResult> => {
    const subject = rateLimitSubject(ip);
    const accountRateLimitKey = loginAttemptRateLimitKey(subject, username);
    assertIpLoginRateLimit(subject);
    assertLoginRateLimit(accountRateLimitKey);
    assertUsernameLoginRateLimit(username, subject);
    // Prenotati subito, nello stesso tratto sincrono dei controlli: vedi `reserveLoginAttempts`.
    // Si rilasciano appena l'esito della password è registrato, non a sessione creata.
    const release = reserveLoginAttempts(subject, accountRateLimitKey, usernameRateLimitKey(username));

    const invalidCredentialsError = new AuthManagerError("Nome utente o password non validi", 401);
    let user: UserRow | undefined;

    try {
        const rows = await db.select().from(userTable).where(eq(userTable.username, username)).limit(1);
        user = rows[0];

        // Verifica sempre una password (reale o esca) così il tempo di risposta non rivela
        // se lo username esiste.
        const isPasswordValid = await verifyPassword(password, user ? user.passwordHash : await getDummyPasswordHash());

        if (!user || !isPasswordValid) {
            registerFailedLogin(subject);
            registerFailedLogin(accountRateLimitKey);
            // Un nome inventato va nella mappa con il tetto: quella degli account non deve crescere.
            (user ? registerFailedAccountAttempt : registerFailedLogin)(usernameRateLimitKey(username));
            throw invalidCredentialsError;
        }
    } finally {
        release();
    }

    // Il contatore si azzera solo quando nasce davvero una sessione, non a password
    // verificata: con la 2FA attiva azzerarlo qui permetteva a chi conosce la password di
    // alternare un login e quattro codici sbagliati, cioè tentativi illimitati sul secondo
    // fattore. Per lo stesso motivo non lo azzera un account disabilitato.
    if (!user.active) {
        throw new AuthManagerError("Questo account è stato disabilitato. Contatta un amministratore.", 403);
    }

    // Il secondo fattore si scopre solo adesso, a password già verificata: annunciarlo prima
    // direbbe a un estraneo quali account sono protetti e quali no.
    if (isTwoFactorActive(user)) {
        // Il segreto non si legge qui ma al secondo passo, e se nel frattempo non si decifra
        // più la 2FA resta al suo posto: si entra con un codice di recupero, che è un hash nel
        // database e non dipende da `data/secret.key` (vedi `readTotpSecret`).
        return { status: "twoFactorRequired", challengeId: createTwoFactorChallenge(user.id) };
    }

    registerSuccessfulLogin(accountRateLimitKey);
    rememberLoginSource(username, subject);
    return createSessionForUser(user, userAgent, deviceId);
};

/**
 * Gira a ogni richiesta autenticata, compreso il controllo dello stato dell'aggiornamento che ogni
 * scheda aperta fa ogni pochi secondi: una query sola. Prima erano due — la sessione, poi
 * `getAdminUserId` — cioè due giri verso il database per ogni chiamata all'API. Se l'utente è
 * l'admin (il primo account mai creato) lo dice qui una sottoquery, con la stessa regola di
 * `getAdminUserId`.
 */
export const getSessionUser = async (
    token: string,
    /** Chiamata quando la scadenza è stata spostata in avanti: chi ha il cookie lo deve riscrivere. */
    onRenew?: (expiresAt: Date) => void
): Promise<PublicUser | null> => {
    const tokenHash = hashSessionToken(token);
    const rows = await db
        .select({
            expiresAt: sessionTable.expiresAt,
            lastSeenAt: sessionTable.lastSeenAt,
            sessionCreatedAt: sessionTable.createdAt,
            id: userTable.id,
            username: userTable.username,
            created_at: userTable.created_at,
            mustChangePassword: userTable.mustChangePassword,
            active: userTable.active,
            totpConfirmedAt: userTable.totpConfirmedAt,
            collaboratorId: userTable.collaboratorId,
            isAdmin: sql<boolean>`${userTable.id} = (select min("id") from "user")`,
        })
        .from(sessionTable)
        .innerJoin(userTable, eq(sessionTable.userId, userTable.id))
        .where(eq(sessionTable.tokenHash, tokenHash))
        .limit(1);

    const row = rows[0];
    if (!row) {
        return null;
    }

    const now = Date.now();

    if (row.expiresAt.getTime() <= now || !row.active) {
        await db.delete(sessionTable).where(eq(sessionTable.tokenHash, tokenHash));
        return null;
    }

    // Questa è l'unica occasione in cui si sa che la sessione è davvero in uso: è qui che
    // passa ogni richiesta autenticata. Si scrive solo se l'ultimo segno di vita è vecchio
    // (vedi `sessionTouchIntervalMs`), altrimenti ogni pagina aperta costerebbe una UPDATE.
    if (now - row.lastSeenAt.getTime() >= sessionTouchIntervalMs) {
        // Lo stesso UPDATE rinnova la scadenza, entro il tetto assoluto dal login.
        const renewedExpiresAt = new Date(
            Math.min(now + sessionIdleDurationMs, row.sessionCreatedAt.getTime() + sessionAbsoluteDurationMs)
        );
        await db
            .update(sessionTable)
            .set({ lastSeenAt: new Date(now), expiresAt: renewedExpiresAt })
            .where(eq(sessionTable.tokenHash, tokenHash));
        onRenew?.(renewedExpiresAt);
    }

    return toPublicUser(row, row.isAdmin === true);
};

export const deleteSession = (token: string) =>
    db.delete(sessionTable).where(eq(sessionTable.tokenHash, hashSessionToken(token)));

/**
 * `getSessionUser` cancella una sessione scaduta solo se qualcuno presenta proprio quel
 * token: le sessioni di chi chiude il browser e non torna più resterebbero in tabella
 * per sempre. Questa passa periodica le rimuove comunque.
 */
const deleteExpiredSessions = async () => {
    const deleted = await db.delete(sessionTable).where(lt(sessionTable.expiresAt, new Date())).returning({
        tokenHash: sessionTable.tokenHash,
    });

    return deleted.length;
};

let sessionCleanupTimer: NodeJS.Timeout | null = null;

const runSessionCleanup = async () => {
    try {
        const removed = await deleteExpiredSessions();
        recordJobRun("sessions");
        if (removed > 0) {
            console.log(`Sessioni scadute rimosse: ${removed}`);
        }
    } catch (error) {
        recordJobRun("sessions", error);
        console.error("Errore pulizia sessioni scadute:", error);
    }
};

export const startSessionCleanupScheduler = () => {
    if (sessionCleanupTimer) {
        return;
    }

    void runSessionCleanup();

    sessionCleanupTimer = setInterval(() => {
        void runSessionCleanup();
    }, sessionCleanupIntervalMs);

    // Come lo scheduler dei backup: non deve tenere vivo il processo allo spegnimento.
    sessionCleanupTimer.unref();
};

export const stopSessionCleanupScheduler = () => {
    if (!sessionCleanupTimer) {
        return;
    }

    clearInterval(sessionCleanupTimer);
    sessionCleanupTimer = null;
};

const deleteAllSessionsForUser = (userId: number) => db.delete(sessionTable).where(eq(sessionTable.userId, userId));

type SessionSummary = {
    /**
     * Lo sha256 del token, lo stesso che sta in tabella: espone un one-way hash, non il
     * token stesso, e serve solo come identificativo per la revoca (vedi `revokeSession`).
     */
    id: string;
    createdAt: string;
    expiresAt: string;
    /** Ultima richiesta autenticata fatta con questa sessione (vedi `getSessionUser`). */
    lastSeenAt: string;
    /** "Chrome su Windows", o `null` se l'header non dice abbastanza (vedi `describeUserAgent`). */
    device: string | null;
    /** Il nome dato a questo dispositivo da chi lo usa (vedi `setDeviceName`), se ne ha uno. */
    deviceName: string | null;
    isCurrent: boolean;
};

export const listSessionsForUser = async (userId: number, currentToken?: string): Promise<SessionSummary[]> => {
    await requireUserById(userId);

    const currentTokenHash = currentToken ? hashSessionToken(currentToken) : null;
    const rows = await db
        .select({
            tokenHash: sessionTable.tokenHash,
            createdAt: sessionTable.createdAt,
            expiresAt: sessionTable.expiresAt,
            lastSeenAt: sessionTable.lastSeenAt,
            userAgent: sessionTable.userAgent,
            deviceName: userDeviceTable.name,
        })
        .from(sessionTable)
        .leftJoin(
            userDeviceTable,
            and(
                eq(userDeviceTable.userId, sessionTable.userId),
                eq(userDeviceTable.deviceHash, sessionTable.deviceHash)
            )
        )
        // Le scadute non sono sessioni aperte: restano in tabella al massimo un'ora, finché
        // non passa `deleteExpiredSessions`, ma nel frattempo comparivano nell'elenco come
        // tutte le altre. Il filtro le esclude a prescindere da quando gira la pulizia.
        .where(and(eq(sessionTable.userId, userId), gt(sessionTable.expiresAt, new Date())))
        // Prima l'ultima usata, non l'ultima aperta: è l'ordine in cui si cerca la propria.
        .orderBy(desc(sessionTable.lastSeenAt));

    return rows.map((row) => ({
        id: row.tokenHash,
        createdAt: row.createdAt.toISOString(),
        expiresAt: row.expiresAt.toISOString(),
        lastSeenAt: row.lastSeenAt.toISOString(),
        // Fuori esce l'etichetta, non l'header: al chiamante serve riconoscere il dispositivo,
        // non la stringa con cui il browser si presenta.
        device: describeUserAgent(row.userAgent),
        deviceName: row.deviceName,
        isCurrent: row.tokenHash === currentTokenHash,
    }));
};

/**
 * Dà (o toglie, con `null`) il nome al dispositivo della sessione con cui si sta chiamando. Solo
 * il proprio dispositivo e solo da lì: un amministratore che guarda le sessioni altrui non sa
 * quale sia il portatile di chi, e sbaglierebbe il nome. Una sessione senza identità di
 * dispositivo (aperta prima di questa funzione, o con il cookie bloccato) risponde 409: il nome
 * non avrebbe dove restare, e con un nuovo accesso il dispositivo prende la sua identità.
 */
export const setDeviceName = async (userId: number, currentToken: string, name: string | null): Promise<void> => {
    const [session] = await db
        .select({ deviceHash: sessionTable.deviceHash })
        .from(sessionTable)
        .where(and(eq(sessionTable.userId, userId), eq(sessionTable.tokenHash, hashSessionToken(currentToken))))
        .limit(1);

    if (!session?.deviceHash) {
        throw new AuthManagerError("Per dare un nome a questo dispositivo esci e accedi di nuovo.", 409);
    }

    if (name === null) {
        await db
            .delete(userDeviceTable)
            .where(and(eq(userDeviceTable.userId, userId), eq(userDeviceTable.deviceHash, session.deviceHash)));
        return;
    }

    await db
        .insert(userDeviceTable)
        .values({ userId, deviceHash: session.deviceHash, name })
        .onConflictDoUpdate({ target: [userDeviceTable.userId, userDeviceTable.deviceHash], set: { name } });
};

/** Filtrata per userId: anche se l'hash non si indovina, resta scorretto revocare la
 * sessione di un altro utente passando un id che non gli appartiene. */
export const revokeSession = async (userId: number, sessionId: string): Promise<void> => {
    await db.delete(sessionTable).where(and(eq(sessionTable.userId, userId), eq(sessionTable.tokenHash, sessionId)));
};

const deleteOtherSessionsForUser = (userId: number, currentToken: string) =>
    db
        .delete(sessionTable)
        .where(and(eq(sessionTable.userId, userId), ne(sessionTable.tokenHash, hashSessionToken(currentToken))));

export const listUsers = async (): Promise<PublicUser[]> => {
    const [rows, adminId] = await Promise.all([
        db.select().from(userTable).orderBy(userTable.username),
        getAdminUserId(),
    ]);
    return rows.map((row) => toPublicUser(row, row.id === adminId));
};

export const createUser = async (username: string) => {
    const password = generateCompliantPassword();
    const passwordHash = await hashPassword(password);
    const [user] = await db.insert(userTable).values({ username, passwordHash, mustChangePassword: true }).returning();

    return { user: await buildPublicUser(user), generatedPassword: password };
};

export const regeneratePassword = async (userId: number) => {
    const user = await requireUserById(userId);

    const password = generateCompliantPassword();
    const passwordHash = await hashPassword(password);
    await db.update(userTable).set({ passwordHash, mustChangePassword: true }).where(eq(userTable.id, userId));
    // La vecchia password smette di funzionare: chiunque fosse loggato con quell'account
    // (incluso un eventuale ladro di sessione) deve rifare il login con quella nuova.
    await deleteAllSessionsForUser(userId);
    await alertPasswordChanged(user, "admin");

    return {
        user: { ...(await buildPublicUser(user)), mustChangePassword: true },
        generatedPassword: password,
    };
};

export const setUserActive = async (userId: number, active: boolean): Promise<PublicUser> => {
    // Un'unica query invece di SELECT + UPDATE: il RETURNING dice da solo se la riga c'era.
    const [updated] = await db.update(userTable).set({ active }).where(eq(userTable.id, userId)).returning();

    if (!updated) {
        throw new AuthManagerError("Utente non trovato", 404);
    }

    if (!active) {
        // Disattivare l'account deve invalidare subito eventuali sessioni già aperte.
        await deleteAllSessionsForUser(userId);
    }

    return buildPublicUser(updated);
};

/**
 * Collega l'account a un collaboratore, o lo scollega con `null`. Lo stesso collaboratore può
 * stare su più account (migrazione 0061). Il collaboratore inesistente lo respinge la FK, che
 * `errorHandler` traduce in 400: nessun controllo a parte, che sarebbe una query e una corsa.
 */
export const setUserCollaborator = async (userId: number, collaboratorId: number | null): Promise<PublicUser> => {
    const [updated] = await db.update(userTable).set({ collaboratorId }).where(eq(userTable.id, userId)).returning();

    if (!updated) {
        throw new AuthManagerError("Utente non trovato", 404);
    }

    return buildPublicUser(updated);
};

/** Restituisce il nome dell'utente eliminato, per il registro delle azioni. */
export const deleteUser = async (userId: number): Promise<string> => {
    const { username } = await requireUserById(userId);

    // Le FK verso questa tabella non bloccano mai l'eliminazione, senza bisogno di un messaggio
    // dedicato in errorHandler.ts: sessioni e codici di recupero 2FA se ne vanno con l'utente
    // (cascata), mentre «Da acquistare» (aggiunto da / tolto da) resta e perde solo il nome (SET NULL).
    await db.delete(userTable).where(eq(userTable.id, userId));
    return username;
};

/** Per il registro delle azioni: vedi la rotta di login. */
export const usernameExists = async (username: string): Promise<boolean> => {
    const rows = await db.select({ id: userTable.id }).from(userTable).where(eq(userTable.username, username)).limit(1);
    return rows.length > 0;
};

export const changeOwnPassword = async (
    userId: number,
    currentPassword: string,
    newPassword: string,
    currentSessionToken: string
): Promise<void> => {
    const user = await requireUserById(userId);

    await assertCurrentPassword(user, currentPassword, "La password attuale non è corretta");

    // Dopo la verifica: prima direbbe qualcosa a chi non conosce la password. Senza, il cambio
    // obbligatorio si superava rimettendo la password provvisoria, che l'admin conosce.
    if (newPassword === currentPassword) {
        throw new AuthManagerError("La nuova password deve essere diversa da quella attuale", 400);
    }

    const passwordHash = await hashPassword(newPassword);
    await db.update(userTable).set({ passwordHash, mustChangePassword: false }).where(eq(userTable.id, userId));
    // Disconnette tutte le altre sessioni (es. un token rubato), mantenendo attiva solo quella corrente.
    await deleteOtherSessionsForUser(userId, currentSessionToken);

    if (userId === (await getAdminUserId())) {
        await removeInitialAdminPasswordFile();
    }

    // Il cambio obbligatorio al primo accesso è atteso: avvisare sarebbe solo rumore.
    if (!user.mustChangePassword) {
        await alertPasswordChanged(user, "user");
    }
};

/* -------------------------------------------------------------------------------------
 * Autenticazione a due fattori (TOTP)
 *
 * La logica di calcolo sta nei moduli senza database — `totp.ts`, `recoveryCodes.ts`,
 * `twoFactorChallenge.ts` — e qui si limita a incontrare le righe della tabella `user`.
 * ---------------------------------------------------------------------------------- */

const findUserById = async (userId: number): Promise<UserRow | undefined> => {
    const rows = await db.select().from(userTable).where(eq(userTable.id, userId)).limit(1);
    return rows[0];
};

const requireUserById = async (userId: number): Promise<UserRow> => {
    const user = await findUserById(userId);

    if (!user) {
        throw new AuthManagerError("Utente non trovato", 404);
    }

    return user;
};

/** La 2FA conta come attiva solo a segreto confermato: uno generato e mai usato non vale. */
const isTwoFactorActive = (user: Pick<UserRow, "totpConfirmedAt">): boolean => user.totpConfirmedAt !== null;

const clearTwoFactor = async (userId: number): Promise<void> => {
    await db.transaction(async (tx) => {
        await tx
            .update(userTable)
            .set({ totpSecret: null, totpConfirmedAt: null, totpLastStep: null })
            .where(eq(userTable.id, userId));
        await deleteRecoveryCodes(userId, tx);
    });
};

/**
 * Il segreto in chiaro, oppure null se non c'è o non si decifra.
 *
 * Un segreto che non si decifra lascia la 2FA chiusa, non la toglie. Fino al 2026-09-14 la
 * toglieva e faceva entrare con la sola password, pensando al ripristino su un'altra macchina;
 * ma lo stesso ramo scattava per *qualunque* errore su `data/secret.key`, e diventava un modo
 * per disinnescare il secondo fattore di tutti, admin compreso, a chi ne conosceva la password.
 * Chi resta senza codici dall'app entra con un codice di recupero (hash nel database, non
 * dipendono dalla chiave); un admin può disattivare la 2FA di un altro utente; per l'admin
 * senza codici c'è `scripts/reset-admin-password.sh --reset-2fa` sulla VM.
 *
 * Il ripristino, l'unico caso in cui la chiave cambia di proposito, lo gestisce
 * `clearUnreadableTwoFactorSecrets` alla fine del ripristino stesso.
 */
const readTotpSecret = async (user: UserRow): Promise<string | null> => {
    if (!user.totpSecret) {
        return null;
    }

    try {
        return await decryptSecret(user.totpSecret);
    } catch {
        // Un segreto di una configurazione ancora da confermare non protegge niente: basta
        // ricominciare l'attivazione, non serve avvisare nessuno.
        if (!isTwoFactorActive(user)) {
            return null;
        }

        console.error(`Segreto TOTP non decifrabile per l'utente ${user.id}: la 2FA resta attiva.`);

        await recordNotification({
            dedupeKey: `two-factor-secret-unreadable:${user.id}`,
            severity: "warning",
            title: "Codici dell'app di autenticazione non verificabili",
            message:
                `Il secondo fattore di "${user.username}" non è leggibile con la chiave presente in ` +
                "data/secret.key, quindi i codici dell'app vengono rifiutati. Si entra con un codice di " +
                "recupero; un amministratore può disattivare la 2FA dell'utente dalla gestione utenti, e " +
                "per l'amministratore senza codici resta scripts/reset-admin-password.sh --reset-2fa sulla VM.",
            link: "/settings?section=security",
        });

        return null;
    }
};

/**
 * Dopo un ripristino: toglie la 2FA agli utenti il cui segreto non si decifra con la chiave di
 * questa macchina, e restituisce i loro nomi.
 *
 * `data/secret.key` resta fuori dai backup di proposito (`backupFiles.ts`), quindi un
 * ripristino su un'altra macchina porta segreti che qui non si leggono. È l'unico momento in
 * cui azzerarli è giusto: lo fa un admin già entrato con la sua 2FA, avviando un ripristino,
 * non un errore qualsiasi incontrato al login. Senza, dopo il ripristino su una macchina nuova
 * tutti gli utenti con la 2FA — admin compreso — dovrebbero entrare con i codici di recupero.
 */
export const clearUnreadableTwoFactorSecrets = async (): Promise<string[]> => {
    const users = await db.select().from(userTable).where(isNotNull(userTable.totpSecret));
    const cleared: string[] = [];

    for (const user of users) {
        try {
            await decryptSecret(user.totpSecret!);
        } catch {
            await clearTwoFactor(user.id);
            cleared.push(user.username);
        }
    }

    if (cleared.length > 0) {
        await recordNotification({
            dedupeKey: "two-factor-cleared-after-restore",
            severity: "warning",
            title: "Verifica in due passaggi da riattivare",
            message:
                "Il backup ripristinato è stato cifrato con una chiave diversa da quella di questa macchina: " +
                `la verifica in due passaggi di ${cleared.map((username) => `"${username}"`).join(", ")} ` +
                "è stata disattivata e va riattivata dalle impostazioni.",
            link: "/settings?section=security",
        });
    }

    return cleared;
};

type SecondFactorResult = { valid: false } | { valid: true; usedRecoveryCode: boolean };

/**
 * Verifica il codice del secondo passo, che sia un TOTP o un codice di recupero. Il formato
 * decide da solo quale dei due: otto caratteri dell'alfabeto dei codici di recupero contro
 * sei cifre, quindi nessuna ambiguità e nessuna scelta da chiedere a chi sta entrando.
 */
const checkSecondFactorCode = async (user: UserRow, code: string): Promise<SecondFactorResult> => {
    const trimmedCode = code.trim();

    if (looksLikeRecoveryCode(trimmedCode)) {
        const consumed = await consumeRecoveryCode(user.id, hashRecoveryCode(trimmedCode));
        return consumed ? { valid: true, usedRecoveryCode: true } : { valid: false };
    }

    const secret = await readTotpSecret(user);

    if (!secret) {
        return { valid: false };
    }

    const result = verifyTotp(secret, trimmedCode, { lastStep: user.totpLastStep });

    if (!result.valid) {
        return { valid: false };
    }

    // Salvato subito: è questo a rendere il codice monouso dentro i suoi trenta secondi. A decidere è
    // il database, come in `consumeRecoveryCode`: `user` è stato letto prima, e di due richieste
    // insieme con lo stesso codice ne passa una sola. Il segreto è nella condizione perché nel
    // frattempo la 2FA può essere stata tolta o rifatta.
    const accepted = await db
        .update(userTable)
        .set({ totpLastStep: result.step })
        .where(
            and(
                eq(userTable.id, user.id),
                eq(userTable.totpSecret, user.totpSecret ?? ""),
                or(isNull(userTable.totpLastStep), lt(userTable.totpLastStep, result.step))
            )
        )
        .returning({ id: userTable.id });

    return accepted.length > 0 ? { valid: true, usedRecoveryCode: false } : { valid: false };
};

/**
 * Il limite sul secondo fattore è per account, non solo per IP e per challenge: il challenge
 * muore dopo cinque codici ma se ne apre un altro rifacendo il login, e l'IP si cambia. Il
 * contatore dell'utente invece segue il bersaglio, da qualunque strada arrivino i tentativi —
 * il login e le rotte che chiedono password e codice passano tutte da qui.
 *
 * Costo accettato: chi conosce la password può tenere l'utente fuori dal secondo passo
 * sbagliando codici di proposito. È il male minore rispetto a indovinarlo, e resta visibile:
 * la password è compromessa e va cambiata comunque.
 */
const verifySecondFactor = async (user: UserRow, code: string): Promise<SecondFactorResult> => {
    const rateLimitKey = secondFactorRateLimitKey(user.id);
    assertLoginRateLimit(rateLimitKey);
    // Prenotato subito, nello stesso tratto sincrono del controllo: vedi `reserveLoginAttempts`.
    // Il tetto di cinque su questa chiave vale anche per i tentativi in parallelo sullo stesso
    // challenge, che ha lo stesso tetto e viene contato dopo.
    const release = reserveLoginAttempts(rateLimitKey);

    try {
        const result = await checkSecondFactorCode(user, code);

        if (result.valid) {
            registerSuccessfulLogin(rateLimitKey);
        } else {
            // Uguale e non «almeno»: un avviso per finestra, non uno per ogni errore successivo.
            if (registerFailedAccountAttempt(rateLimitKey) === secondFactorAlertThreshold) {
                await alertSecondFactorErrors(user);
            }
        }

        return result;
    } finally {
        release();
    }
};

export const completeTwoFactorLogin = async (
    challengeId: string,
    code: string,
    ip: string,
    userAgent?: string | null,
    deviceId?: string | null
): Promise<LoginResult> => {
    const subject = rateLimitSubject(ip);
    assertIpLoginRateLimit(subject);

    // 410 e non 401: 401 è "questo codice è sbagliato, riprova", 410 è "non c'è più niente
    // da verificare, ricomincia dalla password". Il client deve poter distinguere i due casi
    // senza leggere il testo del messaggio, che è scritto per le persone e cambierà.
    const expiredChallengeError = new AuthManagerError("Sessione di accesso scaduta. Ripeti l'accesso.", 410);
    const userId = getTwoFactorChallengeUserId(challengeId);

    if (userId === null) {
        throw expiredChallengeError;
    }

    const user = await findUserById(userId);

    // L'account può essere cambiato nei minuti in cui il challenge è rimasto aperto:
    // disabilitato da un admin, oppure con la 2FA appena tolta da un'altra sessione.
    if (!user || !user.active || !isTwoFactorActive(user)) {
        deleteTwoFactorChallenge(challengeId);
        throw expiredChallengeError;
    }

    const result = await verifySecondFactor(user, code);

    if (!result.valid) {
        // Tre limiti insieme: i tentativi su questo challenge, quelli dell'utente (contati in
        // `verifySecondFactor`) e quelli complessivi dell'IP. Un milione di combinazioni si
        // esaurisce in fretta, se si può provare all'infinito.
        registerFailedLogin(subject);
        const challengeStillOpen = registerFailedTwoFactorAttempt(challengeId);

        throw challengeStillOpen
            ? new AuthManagerError("Codice non valido", 401)
            : new AuthManagerError("Troppi codici errati. Ripeti l'accesso.", 410);
    }

    deleteTwoFactorChallenge(challengeId);
    // Come al primo passo: si azzera il contatore di questo nome utente da questo IP, mai
    // quello complessivo dell'IP.
    registerSuccessfulLogin(loginAttemptRateLimitKey(subject, user.username));
    rememberLoginSource(user.username, subject);

    if (result.usedRecoveryCode) {
        // Il registro delle azioni non può attribuire questa richiesta, che arriva senza
        // sessione: l'unica traccia di "qualcuno è entrato senza il telefono" è questa.
        const remaining = await countUnusedRecoveryCodes(user.id);

        await recordNotification({
            dedupeKey: `two-factor-recovery-code-used:${user.id}`,
            severity: remaining === 0 ? "warning" : "info",
            title: "Accesso con un codice di recupero",
            message:
                `L'utente "${user.username}" è entrato usando un codice di recupero. ` +
                (remaining === 0
                    ? "Era l'ultimo rimasto: senza rigenerarli, perdere il telefono ora significa non rientrare più."
                    : `Ne restano ${remaining}.`),
            link: "/settings?section=security",
        });
    }

    return createSessionForUser(user, userAgent, deviceId);
};

type TwoFactorStatus = { enabled: boolean; remainingRecoveryCodes: number };

export const getTwoFactorStatus = async (userId: number): Promise<TwoFactorStatus> => {
    const user = await requireUserById(userId);

    return {
        enabled: isTwoFactorActive(user),
        remainingRecoveryCodes: isTwoFactorActive(user) ? await countUnusedRecoveryCodes(userId) : 0,
    };
};

type TwoFactorSetup = { secretBase32: string; otpauthUri: string; qrDataUrl: string };

export const startTwoFactorSetup = async (userId: number, password: string): Promise<TwoFactorSetup> => {
    const user = await requireUserById(userId);

    await assertCurrentPassword(user, password, "La password non è corretta");

    // Senza questo controllo la sola password basterebbe a sostituire un secondo fattore
    // attivo con uno nuovo: chi l'avesse rubata rientrerebbe, e la 2FA non proteggerebbe
    // proprio dal caso per cui esiste. Per cambiare segreto si disattiva e si riattiva, e
    // disattivare richiede anche un codice.
    if (isTwoFactorActive(user)) {
        throw new AuthManagerError("L'autenticazione a due fattori è già attiva", 400);
    }

    const secretBase32 = generateTotpSecret();
    await db
        .update(userTable)
        .set({ totpSecret: await encryptSecret(secretBase32), totpConfirmedAt: null, totpLastStep: null })
        .where(eq(userTable.id, userId));

    // "EasyLab - azienda": nell'app di autenticazione l'account dice a cosa serve il codice (EasyLab) e di chi è
    // l'installazione, come nell'oggetto delle email di accesso.
    const company = await getCompanySettings();
    const otpauthUri = buildOtpauthUri({ secretBase32, account: user.username, issuer: `EasyLab - ${company.name}` });

    // Il QR nasce qui e viaggia dentro il JSON come data URL: se il segreto stesse in un URL
    // finirebbe nei log del server, nella cronologia del browser e nel referrer.
    return { secretBase32, otpauthUri, qrDataUrl: await QRCode.toDataURL(otpauthUri) };
};

export const confirmTwoFactorSetup = async (
    userId: number,
    code: string,
    currentSessionToken: string
): Promise<{ recoveryCodes: string[] }> => {
    const user = await requireUserById(userId);

    if (isTwoFactorActive(user)) {
        throw new AuthManagerError("L'autenticazione a due fattori è già attiva", 400);
    }

    const noSetupInProgressError = new AuthManagerError(
        "Nessuna configurazione in corso: ricomincia dall'inizio.",
        400
    );

    if (!user.totpSecret) {
        throw noSetupInProgressError;
    }

    const secret = await readTotpSecret(user);

    if (!secret) {
        throw noSetupInProgressError;
    }

    // Il codice qui non passa da `verifySecondFactor`: quello accetta anche i codici di
    // recupero, che a questo punto non esistono ancora. Serve la prova che l'app abbia
    // davvero acquisito il segreto, e solo un TOTP la fornisce.
    const result = verifyTotp(secret, code);

    if (!result.valid) {
        throw new AuthManagerError("Il codice non è corretto", 400);
    }

    const recoveryCodes = generateRecoveryCodes();

    // Tutto o niente: con la 2FA attiva e i codici non salvati, perso il telefono non si rientra più.
    // La condizione ferma la seconda di due conferme insieme, che mostrerebbe codici già sostituiti.
    await db.transaction(async (tx) => {
        const confirmed = await tx
            .update(userTable)
            .set({ totpConfirmedAt: new Date(), totpLastStep: result.step })
            .where(
                and(
                    eq(userTable.id, userId),
                    eq(userTable.totpSecret, user.totpSecret ?? ""),
                    isNull(userTable.totpConfirmedAt)
                )
            )
            .returning({ id: userTable.id });

        if (confirmed.length === 0) {
            throw noSetupInProgressError;
        }

        await replaceRecoveryCodes(
            userId,
            recoveryCodes.map((recoveryCode) => hashRecoveryCode(recoveryCode)),
            tx
        );
    });
    // Come il cambio password: da adesso l'account ha una protezione in più, e le sessioni
    // aperte altrove sono nate senza. Resta viva solo quella da cui è stata attivata.
    await deleteOtherSessionsForUser(userId, currentSessionToken);

    return { recoveryCodes };
};

/**
 * Password *e* secondo fattore: sono le operazioni che indeboliscono o rinnovano la 2FA, e
 * chiederne uno solo la renderebbe aggirabile da chi ha ottenuto quell'uno.
 */
const assertPasswordAndSecondFactor = async (userId: number, password: string, code: string): Promise<UserRow> => {
    const user = await requireUserById(userId);

    await assertCurrentPassword(user, password, "La password non è corretta");

    if (!isTwoFactorActive(user)) {
        throw new AuthManagerError("L'autenticazione a due fattori non è attiva", 400);
    }

    if (!(await verifySecondFactor(user, code)).valid) {
        throw new AuthManagerError("Il codice non è corretto", 400);
    }

    return user;
};

export const disableTwoFactor = async (userId: number, password: string, code: string): Promise<void> => {
    const user = await assertPasswordAndSecondFactor(userId, password, code);
    await clearTwoFactor(userId);
    await alertTwoFactorDisabled(user, "user");
};

export const regenerateRecoveryCodes = async (
    userId: number,
    password: string,
    code: string
): Promise<{ recoveryCodes: string[] }> => {
    await assertPasswordAndSecondFactor(userId, password, code);

    const recoveryCodes = generateRecoveryCodes();
    await replaceRecoveryCodes(
        userId,
        recoveryCodes.map((recoveryCode) => hashRecoveryCode(recoveryCode))
    );

    return { recoveryCodes };
};

/**
 * Sblocco da amministratore per il telefono perso senza codici di recupero rimasti.
 *
 * L'admin non vede mai il segreto e non può leggerlo: può solo toglierlo. È l'unica
 * asimmetria accettabile — e va tenuta tale, perché "mostrami il QR di un altro" sarebbe
 * una scorciatoia per entrare al posto suo.
 */
export const adminDisableTwoFactor = async (userId: number): Promise<PublicUser> => {
    const user = await requireUserById(userId);

    await clearTwoFactor(userId);
    // Se si è arrivati qui è perché l'account era irraggiungibile: eventuali sessioni ancora
    // aperte da qualche parte non sono più fidate.
    await deleteAllSessionsForUser(userId);

    if (isTwoFactorActive(user)) {
        await alertTwoFactorDisabled(user, "admin");
    }

    return buildPublicUser({ ...user, totpConfirmedAt: null });
};

/**
 * Per le azioni da amministratore rivolte al *proprio* account: una sessione admin rubata
 * non deve bastare a togliere il secondo fattore a chi l'ha aperta. Il codice non si chiede —
 * il caso per cui la rotta esiste è proprio il telefono perso — ma la password sì, con lo
 * stesso limite di tentativi delle altre rotte che la richiedono.
 */
export const assertOwnPassword = async (userId: number, password: string): Promise<void> => {
    const user = await requireUserById(userId);

    await assertCurrentPassword(user, password, "La password non è corretta");
};
