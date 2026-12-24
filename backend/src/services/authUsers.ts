import { asc, eq } from "drizzle-orm";
import { db } from "../db";
import { userTable } from "../db/schema";
import { ApiError } from "./apiError";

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

export type UserRow = typeof userTable.$inferSelect;

export const toPublicUser = (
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
export const getAdminUserId = async (): Promise<number | null> => {
    const rows = await db.select({ id: userTable.id }).from(userTable).orderBy(asc(userTable.id)).limit(1);
    return rows[0]?.id ?? null;
};

/**
 * `toPublicUser` più la ricerca dell'id admin, che serve a ogni chiamante che costruisce la
 * risposta per un singolo utente: era ripetuta identica in ognuno di quei punti. `listUsers`
 * resta a parte perché cerca l'id admin una sola volta per l'intera pagina, non per riga.
 */
export const buildPublicUser = async (user: Parameters<typeof toPublicUser>[0]): Promise<PublicUser> => {
    const adminId = await getAdminUserId();
    return toPublicUser(user, user.id === adminId);
};

export const findUserById = async (userId: number): Promise<UserRow | undefined> => {
    const rows = await db.select().from(userTable).where(eq(userTable.id, userId)).limit(1);
    return rows[0];
};

export const requireUserById = async (userId: number): Promise<UserRow> => {
    const user = await findUserById(userId);

    if (!user) {
        throw new AuthManagerError("Utente non trovato", 404);
    }

    return user;
};

/** La 2FA conta come attiva solo a segreto confermato: uno generato e mai usato non vale. */
export const isTwoFactorActive = (user: Pick<UserRow, "totpConfirmedAt">): boolean => user.totpConfirmedAt !== null;
