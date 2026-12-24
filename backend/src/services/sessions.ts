import crypto from "node:crypto";
import { and, desc, eq, gt, lt, ne, sql } from "drizzle-orm";
import { db } from "../db";
import { sessionTable, userDeviceTable, userTable } from "../db/schema";
import { sendAlertEmail } from "./alertEmail";
import {
    AuthManagerError,
    buildPublicUser,
    type PublicUser,
    requireUserById,
    toPublicUser,
    type UserRow,
} from "./authUsers";
import { getCompanySettings } from "./companyManager";
import { describeUserAgent, sanitizeUserAgent } from "./deviceLabel";
import { recordJobRun } from "./jobStatus";
import { recordNotification } from "./notificationManager";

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

export type LoginResult =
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
export const createSessionForUser = async (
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

export const deleteAllSessionsForUser = (userId: number) =>
    db.delete(sessionTable).where(eq(sessionTable.userId, userId));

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

export const deleteOtherSessionsForUser = (userId: number, currentToken: string) =>
    db
        .delete(sessionTable)
        .where(and(eq(sessionTable.userId, userId), ne(sessionTable.tokenHash, hashSessionToken(currentToken))));
