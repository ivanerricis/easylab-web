import crypto from "node:crypto";
import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
    changeOwnPassword,
    completeTwoFactorLogin,
    confirmTwoFactorSetup,
    deleteSession,
    disableTwoFactor,
    getTwoFactorStatus,
    listSessionsForUser,
    login,
    regenerateRecoveryCodes,
    revokeSession,
    setDeviceName,
    startTwoFactorSetup,
    usernameExists,
} from "../services/authManager";
import {
    deviceCookieName,
    deviceCookieOptions,
    readDeviceId,
    requireAuth,
    requirePasswordChangeCompleted,
    sessionCookieName,
    sessionCookieOptions,
} from "../middleware/requireAuth";
import { describeName, describeSubject, setAuditSubject } from "../middleware/auditContext";
import { getClientIp } from "../middleware/clientIp";
import { ApiError } from "../services/apiError";
import { isPasswordCompliant, passwordRequirementsMessage } from "../services/passwordPolicy";
import { getTwoFactorChallengeUserId } from "../services/twoFactorChallenge";
import { preferencesPatchSchema, type PreferencesPatch } from "../services/preferenceKeys";
import { getUserPreferences, patchUserPreferences } from "../services/userPreferences";
import { validate, validatedParams } from "./validation";

const authRouter = Router();

// Il cookie scade quando scade la sessione (`expiresAt` di `login`), invece di avere una durata
// sua scritta qui: il passaggio da 30 a 7 giorni aveva dovuto toccare due costanti in due file.
// Con il rinnovo lo riscrive `requireAuth` a ogni spostamento della scadenza.

/**
 * L'identità del dispositivo che sta facendo l'accesso: quella già nel cookie, o una nuova. Il
 * cookie si scrive solo a login riuscito (`rememberDevice`), e a ogni accesso si rinnova, così
 * un dispositivo usato di frequente non lo perde per scadenza.
 */
const deviceIdFor = (req: Request) => readDeviceId(req) ?? crypto.randomBytes(16).toString("hex");

const rememberDevice = (res: Response, deviceId: string) => {
    res.cookie(deviceCookieName, deviceId, deviceCookieOptions);
};

const loginBodySchema = z
    .object({
        username: z.string().trim().min(1).max(50),
        password: z.string().min(1).max(512),
    })
    .strict();

const passwordBodySchema = z
    .object({
        currentPassword: z.string().min(1).max(512),
        newPassword: z.string().max(512).refine(isPasswordCompliant, { message: passwordRequirementsMessage }),
    })
    .strict();

/**
 * Un codice a sei cifre oppure uno di recupero: quale dei due lo decide il formato, dentro
 * `authManager`. Qui basta un tetto alla lunghezza — vincolare la forma significherebbe
 * ripetere in due punti una regola che cambierebbe insieme, e rispondere 400 invece di 401
 * a un codice sbagliato racconterebbe più di quanto serve a chi sta provando.
 */
const secondFactorCodeSchema = z.string().trim().min(1).max(64);

const twoFactorLoginBodySchema = z
    .object({
        challengeId: z.string().trim().min(1).max(128),
        code: secondFactorCodeSchema,
    })
    .strict();

const twoFactorSetupBodySchema = z.object({ password: z.string().min(1).max(512) }).strict();

const twoFactorCodeBodySchema = z.object({ code: secondFactorCodeSchema }).strict();

const twoFactorPasswordAndCodeBodySchema = z
    .object({
        password: z.string().min(1).max(512),
        code: secondFactorCodeSchema,
    })
    .strict();

const deviceNameBodySchema = z.object({ name: z.string().trim().max(60).nullable() }).strict();

const sessionParamsSchema = z
    .object({
        // sha256 esadecimale, la stessa forma con cui la sessione è salvata in tabella.
        sessionId: z
            .string()
            .trim()
            .regex(/^[0-9a-f]{64}$/),
    })
    .strict();

/**
 * Le rotte che gestiscono il *proprio* secondo fattore. `requirePasswordChangeCompleted` va
 * ripetuto qui a mano: è applicato su `/api` dopo questo router, che quindi ne sarebbe
 * esente — giusto per login e cambio password, che devono restare raggiungibili, sbagliato
 * per queste, dove non ha senso configurare la 2FA prima di aver cambiato la password
 * imposta al primo accesso.
 */
const twoFactorGuards = [requireAuth, requirePasswordChangeCompleted] as const;

/**
 * Il nome tentato va nel registro solo se l'account esiste: nel campo del nome utente finisce
 * spesso, per sbaglio, la password. Sui tentativi già bloccati (429) niente lettura dal database:
 * la risposta deve restare quasi gratis, e il nome sta nelle righe che hanno portato al blocco.
 */
const describeFailedLogin = async (username: string, error: unknown) => {
    if (error instanceof ApiError && error.statusCode === 429) {
        return "(troppi tentativi)";
    }

    try {
        return (await usernameExists(username)) ? describeName(username) : "(utente inesistente)";
    } catch {
        // Il registro non deve cambiare la risposta a chi prova ad accedere.
        return "(utente non verificato)";
    }
};

authRouter.post("/login", validate({ body: loginBodySchema }), async (req, res) => {
    const { username, password } = req.body as { username: string; password: string };
    const deviceId = deviceIdFor(req);
    let result: Awaited<ReturnType<typeof login>>;

    try {
        result = await login(username, password, getClientIp(req), req.get("user-agent"), deviceId);
    } catch (error) {
        setAuditSubject(res, await describeFailedLogin(username, error));
        throw error;
    }

    setAuditSubject(res, describeName(username));

    if (result.status === "twoFactorRequired") {
        // Nessun cookie: finché il secondo fattore manca non esiste una sessione. Il
        // challenge torna nel corpo proprio per questo — non deve essere rimandato indietro
        // dal browser su ogni richiesta come farebbe un cookie.
        res.json({ twoFactorRequired: true, challengeId: result.challengeId });
        return;
    }

    res.cookie(sessionCookieName, result.token, { ...sessionCookieOptions, expires: result.expiresAt });
    rememberDevice(res, deviceId);
    res.json(result.user);
});

authRouter.post("/login/2fa", validate({ body: twoFactorLoginBodySchema }), async (req, res) => {
    const { challengeId, code } = req.body as { challengeId: string; code: string };
    const deviceId = deviceIdFor(req);
    const challengeUserId = getTwoFactorChallengeUserId(challengeId);

    if (challengeUserId !== null) {
        setAuditSubject(res, describeSubject(challengeUserId));
    }

    const result = await completeTwoFactorLogin(challengeId, code, getClientIp(req), req.get("user-agent"), deviceId);

    if (result.status !== "authenticated") {
        // Irraggiungibile: `completeTwoFactorLogin` o autentica o solleva. Il ramo esiste
        // perché il tipo di ritorno è condiviso con il primo passo del login.
        res.status(401).json({ message: "Accesso non riuscito" });
        return;
    }

    setAuditSubject(res, describeSubject(result.user.id, result.user.username));

    res.cookie(sessionCookieName, result.token, { ...sessionCookieOptions, expires: result.expiresAt });
    rememberDevice(res, deviceId);
    res.json(result.user);
});

authRouter.post("/logout", requireAuth, async (req, res) => {
    const token = req.cookies?.[sessionCookieName] as string | undefined;
    if (token) {
        await deleteSession(token);
    }
    res.clearCookie(sessionCookieName, sessionCookieOptions);
    res.status(204).send();
});

authRouter.get("/me", requireAuth, (req, res) => {
    res.json(req.user);
});

/**
 * Le preferenze dell'interfaccia dell'utente (tema, tabelle, calendario...), uguali su ogni suo
 * dispositivo. Solo `requireAuth`: sono di chi le chiede e nessuno può leggere o scrivere quelle
 * di un altro (l'id viene sempre dalla sessione). Le chiavi ammesse sono in `preferenceKeys`.
 */
authRouter.get("/preferences", requireAuth, async (req, res) => {
    res.json({ preferences: await getUserPreferences(req.user!.id) });
});

authRouter.patch("/preferences", requireAuth, validate({ body: preferencesPatchSchema }), async (req, res) => {
    res.json({ preferences: await patchUserPreferences(req.user!.id, req.body as PreferencesPatch) });
});

authRouter.put("/password", requireAuth, validate({ body: passwordBodySchema }), async (req, res) => {
    const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };
    const currentToken = req.cookies?.[sessionCookieName] as string;

    await changeOwnPassword(req.user!.id, currentPassword, newPassword, currentToken);
    res.status(204).send();
});

/**
 * Le proprie sessioni aperte, non quelle di un altro utente: a differenza delle rotte
 * gemelle sotto `/api/users/:id/sessions` (riservate all'admin), qui basta `requireAuth`,
 * perché `listSessionsForUser`/`revokeSession` filtrano già per `req.user!.id` e non per un
 * id passato dal chiamante.
 */
authRouter.get("/sessions", requireAuth, async (req, res) => {
    const currentToken = req.cookies?.[sessionCookieName] as string | undefined;

    res.json(await listSessionsForUser(req.user!.id, currentToken));
});

/**
 * Il nome del dispositivo da cui si sta chiamando (la sessione in uso), non di uno qualunque
 * dell'elenco: vedi `setDeviceName`. Stringa vuota o `null` tolgono il nome.
 */
authRouter.put("/device-name", requireAuth, validate({ body: deviceNameBodySchema }), async (req, res) => {
    const { name } = req.body as { name: string | null };
    const currentToken = req.cookies?.[sessionCookieName] as string;

    await setDeviceName(req.user!.id, currentToken, name || null);
    res.status(204).end();
});

authRouter.delete("/sessions/:sessionId", requireAuth, validate({ params: sessionParamsSchema }), async (req, res) => {
    const { sessionId } = validatedParams<typeof sessionParamsSchema>(req);

    await revokeSession(req.user!.id, sessionId);
    res.status(204).end();
});

authRouter.get("/2fa", ...twoFactorGuards, async (req, res) => {
    res.json(await getTwoFactorStatus(req.user!.id));
});

authRouter.post("/2fa/setup", ...twoFactorGuards, validate({ body: twoFactorSetupBodySchema }), async (req, res) => {
    const { password } = req.body as { password: string };

    res.json(await startTwoFactorSetup(req.user!.id, password));
});

authRouter.post("/2fa/enable", ...twoFactorGuards, validate({ body: twoFactorCodeBodySchema }), async (req, res) => {
    const { code } = req.body as { code: string };
    const currentToken = req.cookies?.[sessionCookieName] as string;

    // I codici di recupero passano di qui una volta sola: non sono più recuperabili dopo,
    // perché in tabella ne resta solo lo sha256.
    res.json(await confirmTwoFactorSetup(req.user!.id, code, currentToken));
});

authRouter.delete(
    "/2fa",
    ...twoFactorGuards,
    validate({ body: twoFactorPasswordAndCodeBodySchema }),
    async (req, res) => {
        const { password, code } = req.body as { password: string; code: string };

        await disableTwoFactor(req.user!.id, password, code);
        res.status(204).send();
    }
);

authRouter.post(
    "/2fa/recovery-codes",
    ...twoFactorGuards,
    validate({ body: twoFactorPasswordAndCodeBodySchema }),
    async (req, res) => {
        const { password, code } = req.body as { password: string; code: string };

        res.json(await regenerateRecoveryCodes(req.user!.id, password, code));
    }
);

export default authRouter;
