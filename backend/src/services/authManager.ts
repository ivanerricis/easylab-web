import fs from "node:fs";
import path from "node:path";
import { asc, eq } from "drizzle-orm";
import { db } from "../db";
import { countUnusedRecoveryCodes } from "../db/queries/recoveryCode";
import { userTable } from "../db/schema";
import {
    assertCurrentPassword,
    assertIpLoginRateLimit,
    assertLoginRateLimit,
    assertUsernameLoginRateLimit,
    loginAttemptRateLimitKey,
    usernameRateLimitKey,
} from "./authRateLimits";
import {
    AuthManagerError,
    buildPublicUser,
    findUserById,
    getAdminUserId,
    isTwoFactorActive,
    type PublicUser,
    requireUserById,
    toPublicUser,
    type UserRow,
} from "./authUsers";
import {
    rateLimitSubject,
    registerFailedAccountAttempt,
    registerFailedLogin,
    registerSuccessfulLogin,
    rememberLoginSource,
    reserveLoginAttempts,
} from "./loginRateLimit";
import { recordNotification } from "./notificationManager";
import { getDummyPasswordHash, hashPassword, verifyPassword } from "./passwordHash";
import { generateCompliantPassword } from "./passwordPolicy";
import { alertPasswordChanged } from "./securityAlerts";
import {
    createSessionForUser,
    deleteAllSessionsForUser,
    deleteOtherSessionsForUser,
    type LoginResult,
} from "./sessions";
import { verifySecondFactor } from "./twoFactor";
import {
    createTwoFactorChallenge,
    deleteTwoFactorChallenge,
    getTwoFactorChallengeUserId,
    registerFailedTwoFactorAttempt,
} from "./twoFactorChallenge";

// La porta d'ingresso: rotte e middleware importano tutto da qui, senza sapere in quale file sta.
export { AuthManagerError, type PublicUser } from "./authUsers";
export {
    deleteSession,
    getSessionUser,
    listSessionsForUser,
    revokeSession,
    setDeviceName,
    startSessionCleanupScheduler,
    stopSessionCleanupScheduler,
} from "./sessions";
export {
    adminDisableTwoFactor,
    clearUnreadableTwoFactorSecrets,
    confirmTwoFactorSetup,
    disableTwoFactor,
    getTwoFactorStatus,
    regenerateRecoveryCodes,
    startTwoFactorSetup,
} from "./twoFactor";

const dataDir = path.join(process.cwd(), "data");

const initialAdminPasswordFilePath = path.join(dataDir, "initial-admin-password.txt");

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
