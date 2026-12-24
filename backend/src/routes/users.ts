import { auditAs, describeSubject, setAuditSubject } from "../middleware/auditContext";
import { Router } from "express";
import { z } from "zod";
import {
    adminDisableTwoFactor,
    assertOwnPassword,
    createUser,
    deleteUser,
    listSessionsForUser,
    listUsers,
    regeneratePassword,
    revokeSession,
    setUserActive,
    setUserCollaborator,
} from "../services/authManager";
import { sessionCookieName } from "../middleware/requireAuth";
import { idParamsSchema } from "./crudRouter";
import { getIdParam, validate } from "./validation";
import { strictIdSchema } from "./fieldSchemas";

const usersRouter = Router();

const createUserBodySchema = z
    .object({
        username: z.string().trim().min(1).max(50),
    })
    .strict();

const sessionParamsSchema = idParamsSchema.extend({
    // sha256 esadecimale, la stessa forma con cui la sessione è salvata in tabella.
    sessionId: z
        .string()
        .trim()
        .regex(/^[0-9a-f]{64}$/),
});

usersRouter.get("/", async (_req, res) => {
    res.json(await listUsers());
});

usersRouter.post("/", auditAs("creato utente"), validate({ body: createUserBodySchema }), async (req, res) => {
    const { username } = req.body as { username: string };

    const created = await createUser(username);

    setAuditSubject(res, describeSubject(created.user.id, created.user.username));
    res.status(201).json(created);
});

/**
 * Mai su sé stessi, come "disabilita" ed "elimina". La rotta consegna una password nuova in
 * chiaro senza chiedere quella attuale: sul proprio account significava che una sessione
 * admin rubata bastava a prendersi l'account per sempre, chiudendo fuori il proprietario.
 * Per sé c'è "Cambia password", che la password attuale la chiede.
 */
usersRouter.post(
    "/:id/regenerate-password",
    auditAs("rigenerata password di utente"),
    validate({ params: idParamsSchema }),
    async (req, res) => {
        const id = getIdParam(req);

        if (id === req.user!.id) {
            res.status(400).json({
                message: 'Per la tua password usa "Cambia password" nelle impostazioni dell\'account',
            });
            return;
        }

        const regenerated = await regeneratePassword(id);

        setAuditSubject(res, describeSubject(regenerated.user.id, regenerated.user.username));
        res.json(regenerated);
    }
);

// Il corpo può mancare del tutto: la password serve solo quando l'admin agisce su di sé.
const disableTwoFactorBodySchema = z
    .object({ password: z.string().min(1).max(512).optional() })
    .strict()
    .optional();

/**
 * Sblocco per il telefono perso senza codici di recupero rimasti.
 *
 * A differenza di "disabilita" ed "elimina" è ammesso anche su sé stessi: togliersi la propria
 * 2FA è l'unico modo che l'admin ha di rientrare senza mettere le mani sulla macchina. Su di
 * sé però chiede la password — il codice no, dato che il telefono è proprio ciò che manca —
 * altrimenti una sessione admin rubata toglierebbe il secondo fattore al suo proprietario.
 */
usersRouter.post(
    "/:id/disable-2fa",
    validate({ params: idParamsSchema, body: disableTwoFactorBodySchema }),
    async (req, res) => {
        const id = getIdParam(req);
        const password = (req.body as { password?: string } | undefined)?.password;

        if (id === req.user!.id) {
            if (!password) {
                res.status(400).json({ message: "Per disattivare la tua verifica in due passaggi serve la password" });
                return;
            }

            await assertOwnPassword(id, password);
        }

        res.json(await adminDisableTwoFactor(id));
    }
);

usersRouter.post(
    "/:id/disable",
    auditAs("disabilitato utente"),
    validate({ params: idParamsSchema }),
    async (req, res) => {
        const id = getIdParam(req);

        if (id === req.user!.id) {
            res.status(400).json({ message: "Non puoi disabilitare il tuo stesso account" });
            return;
        }

        const disabled = await setUserActive(id, false);

        setAuditSubject(res, describeSubject(disabled.id, disabled.username));
        res.json(disabled);
    }
);

usersRouter.post(
    "/:id/enable",
    auditAs("riabilitato utente"),
    validate({ params: idParamsSchema }),
    async (req, res) => {
        const id = getIdParam(req);

        const enabled = await setUserActive(id, true);

        setAuditSubject(res, describeSubject(enabled.id, enabled.username));
        res.json(enabled);
    }
);

const collaboratorBodySchema = z.object({ collaboratorId: strictIdSchema.nullable() }).strict();

/**
 * Collega l'account a un collaboratore (o lo scollega con `null`). Un collaboratore corrisponde al
 * più a un account: il secondo collegamento risponde 409, un collaboratore inesistente 400.
 */
usersRouter.put(
    "/:id/collaborator",
    auditAs("collegato utente a collaboratore"),
    validate({ params: idParamsSchema, body: collaboratorBodySchema }),
    async (req, res) => {
        const id = getIdParam(req);
        const { collaboratorId } = req.body as { collaboratorId: number | null };

        const updated = await setUserCollaborator(id, collaboratorId);

        setAuditSubject(
            res,
            describeSubject(
                updated.id,
                updated.username,
                collaboratorId === null ? "(scollegato)" : `-> collaboratore #${collaboratorId}`
            )
        );
        res.json(updated);
    }
);

usersRouter.delete("/:id", auditAs("eliminato utente"), validate({ params: idParamsSchema }), async (req, res) => {
    const id = getIdParam(req);

    if (id === req.user!.id) {
        res.status(400).json({ message: "Non puoi eliminare il tuo stesso account" });
        return;
    }

    const username = await deleteUser(id);
    setAuditSubject(res, describeSubject(id, username));
    res.status(204).end();
});

usersRouter.get("/:id/sessions", validate({ params: idParamsSchema }), async (req, res) => {
    const id = getIdParam(req);
    const currentToken = req.cookies?.[sessionCookieName] as string | undefined;

    res.json(await listSessionsForUser(id, currentToken));
});

usersRouter.delete("/:id/sessions/:sessionId", validate({ params: sessionParamsSchema }), async (req, res) => {
    const { id, sessionId } = req.params as unknown as { id: number; sessionId: string };

    await revokeSession(id, sessionId);
    res.status(204).end();
});

export default usersRouter;
