import { api } from "./client";
import type { SessionDto } from "./users";

export type UserDto = {
    id: number;
    username: string;
    createdAt: string;
    mustChangePassword: boolean;
    active: boolean;
    isAdmin: boolean;
    twoFactorEnabled: boolean;
    /** Deciso dal server (oggi: admin senza 2FA). Finché è vero l'app mostra solo la configurazione. */
    twoFactorSetupRequired: boolean;
    /** Il collaboratore che è la stessa persona di questo account ("I miei interventi"); `null` se non collegato. */
    collaboratorId: number | null;
};

/**
 * Con la 2FA attiva il primo passo non apre nessuna sessione: risponde 200 con questo
 * corpo al posto dell'utente, e il cookie arriva solo dopo `verifyTwoFactorLogin`.
 */
type TwoFactorChallengeDto = {
    twoFactorRequired: true;
    challengeId: string;
};

export type LoginResult =
    { status: "authenticated"; user: UserDto } | { status: "twoFactorRequired"; challengeId: string };

const isTwoFactorChallenge = (data: UserDto | TwoFactorChallengeDto): data is TwoFactorChallengeDto =>
    "twoFactorRequired" in data;

export const login = async (username: string, password: string): Promise<LoginResult> => {
    const { data } = await api.post<UserDto | TwoFactorChallengeDto>("/auth/login", { username, password });

    return isTwoFactorChallenge(data)
        ? { status: "twoFactorRequired", challengeId: data.challengeId }
        : { status: "authenticated", user: data };
};

/** Secondo passo: il codice a sei cifre dell'app, oppure un codice di recupero. */
export const verifyTwoFactorLogin = async (challengeId: string, code: string) =>
    (await api.post<UserDto>("/auth/login/2fa", { challengeId, code })).data;

export const logout = async () => {
    await api.post("/auth/logout");
};

export const getMe = async () => (await api.get<UserDto>("/auth/me")).data;

type ChangePasswordInput = {
    currentPassword: string;
    newPassword: string;
};

export const changeOwnPassword = async (payload: ChangePasswordInput) => {
    await api.put("/auth/password", payload);
};

/** Le proprie sessioni aperte. La versione per l'admin, su un altro utente, sta in `users.ts`. */
export const listOwnSessions = async () => (await api.get<SessionDto[]>("/auth/sessions")).data;

/**
 * Dà il nome al dispositivo da cui si sta chiamando, o lo toglie con `null`. Solo il proprio
 * e solo da lì: il server lo ricava dalla sessione in uso, non da un id passato.
 */
export const setOwnDeviceName = async (name: string | null) => {
    await api.put("/auth/device-name", { name });
};

export const revokeOwnSession = async (sessionId: string) => {
    await api.delete(`/auth/sessions/${encodeURIComponent(sessionId)}`);
};

/** Le preferenze dell'interfaccia di chi è collegato: chiave di localStorage -> valore (vedi `preferencesSync`). */
export const getOwnPreferences = async () =>
    (await api.get<{ preferences: Record<string, string> }>("/auth/preferences")).data.preferences;

export const patchOwnPreferences = async (changes: { set?: Record<string, string>; remove?: string[] }) =>
    (await api.patch<{ preferences: Record<string, string> }>("/auth/preferences", changes)).data.preferences;
