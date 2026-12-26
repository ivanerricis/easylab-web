import { and, eq, isNotNull, isNull, lt, or } from "drizzle-orm";
import QRCode from "qrcode";
import { db } from "../db";
import {
    consumeRecoveryCode,
    countUnusedRecoveryCodes,
    deleteRecoveryCodes,
    replaceRecoveryCodes,
} from "../db/queries/recoveryCode";
import { userTable } from "../db/schema";
import { assertCurrentPassword, assertLoginRateLimit, secondFactorRateLimitKey } from "./authRateLimits";
import {
    AuthManagerError,
    buildPublicUser,
    isTwoFactorActive,
    type PublicUser,
    requireUserById,
    type UserRow,
} from "./authUsers";
import { getCompanySettings } from "./companyManager";
import { registerFailedAccountAttempt, registerSuccessfulLogin, reserveLoginAttempts } from "./loginRateLimit";
import { recordNotification } from "./notificationManager";
import { generateRecoveryCodes, hashRecoveryCode, looksLikeRecoveryCode } from "./recoveryCodes";
import { decryptSecret, encryptSecret } from "./secretCrypto";
import { alertSecondFactorErrors, alertTwoFactorDisabled, secondFactorAlertThreshold } from "./securityAlerts";
import { deleteAllSessionsForUser, deleteOtherSessionsForUser } from "./sessions";
import { buildOtpauthUri, generateTotpSecret, verifyTotp } from "./totp";

/*
 * Autenticazione a due fattori (TOTP). La logica di calcolo sta nei moduli senza database —
 * `totp.ts`, `recoveryCodes.ts`, `twoFactorChallenge.ts` — e qui si limita a incontrare le righe
 * della tabella `user`.
 */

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
export const verifySecondFactor = async (user: UserRow, code: string): Promise<SecondFactorResult> => {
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
