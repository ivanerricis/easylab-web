import { describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import cookieParser from "cookie-parser";
import request from "supertest";

// Il servizio è mockato: la logica del secondo fattore ha già i suoi test senza database
// (`totp.test.ts`, `recoveryCodes.test.ts`, `twoFactorChallenge.test.ts`), mentre qui
// interessa il contorno — chi riceve un cookie e chi no, quali guardie sono in mezzo, e
// quali risposte arrivano al client.
vi.mock("../services/authManager", () => ({
    login: vi.fn(),
    completeTwoFactorLogin: vi.fn(),
    getSessionUser: vi.fn(),
    getTwoFactorStatus: vi.fn(),
    startTwoFactorSetup: vi.fn(),
    confirmTwoFactorSetup: vi.fn(),
    disableTwoFactor: vi.fn(),
    regenerateRecoveryCodes: vi.fn(),
    changeOwnPassword: vi.fn(),
    deleteSession: vi.fn(),
    listSessionsForUser: vi.fn(),
    revokeSession: vi.fn(),
    setDeviceName: vi.fn(),
    usernameExists: vi.fn(),
}));

vi.mock("../services/userPreferences", () => ({
    getUserPreferences: vi.fn(),
    patchUserPreferences: vi.fn(),
}));

import {
    changeOwnPassword,
    completeTwoFactorLogin,
    confirmTwoFactorSetup,
    deleteSession,
    disableTwoFactor,
    getSessionUser,
    getTwoFactorStatus,
    listSessionsForUser,
    login,
    regenerateRecoveryCodes,
    revokeSession,
    setDeviceName,
    startTwoFactorSetup,
    usernameExists,
} from "../services/authManager";
import { getUserPreferences, patchUserPreferences } from "../services/userPreferences";
import authRouter from "./auth";
import { errorHandler } from "../middleware/errorHandler";
import { deviceCookieName, sessionCookieName } from "../middleware/requireAuth";

const sessionCookie = (token: string) => `${sessionCookieName}=${token}`;
import { ApiError } from "../services/apiError";

const buildApp = () => {
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use("/api/auth", authRouter);
    app.use(errorHandler);
    return app;
};

const publicUser = {
    id: 1,
    username: "mario",
    createdAt: new Date("2026-01-01").toISOString(),
    mustChangePassword: false,
    active: true,
    isAdmin: false,
    twoFactorEnabled: true,
    twoFactorSetupRequired: false,
    collaboratorId: null,
};

const sessionCookieOf = (response: request.Response) =>
    (response.headers["set-cookie"] as unknown as string[] | undefined)?.find((cookie) =>
        cookie.startsWith(`${sessionCookieName}=`)
    );

describe("POST /api/auth/login", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("consegna il cookie di sessione quando la 2FA non è attiva", async () => {
        const expiresAt = new Date("2030-01-08T10:00:00Z");
        vi.mocked(login).mockResolvedValue({
            status: "authenticated",
            token: "un-token",
            expiresAt,
            user: { ...publicUser, twoFactorEnabled: false },
        });

        const response = await request(buildApp())
            .post("/api/auth/login")
            .send({ username: "mario", password: "segreta1!" });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ username: "mario" });
        expect(sessionCookieOf(response)).toContain(sessionCookie("un-token"));
        // Il cookie scade con la sessione, non dopo una durata scritta a parte.
        expect(sessionCookieOf(response)).toContain(`Expires=${expiresAt.toUTCString()}`);
    });

    // Il cuore della 2FA: se una sessione nascesse già qui, il secondo fattore sarebbe una
    // schermata da saltare invece di una porta chiusa. È l'errore che un giorno si
    // introdurrebbe rifattorizzando, e che nient'altro noterebbe.
    it("non consegna nessun cookie quando manca ancora il secondo fattore", async () => {
        vi.mocked(login).mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        const response = await request(buildApp())
            .post("/api/auth/login")
            .send({ username: "mario", password: "segreta1!" });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ twoFactorRequired: true, challengeId: "abc123" });
        expect(sessionCookieOf(response)).toBeUndefined();
    });

    it("propaga lo stato e il messaggio dell'errore del servizio", async () => {
        vi.mocked(login).mockRejectedValue(new ApiError("Nome utente o password non validi", 401));

        const response = await request(buildApp())
            .post("/api/auth/login")
            .send({ username: "mario", password: "sbagliata" });

        expect(response.status).toBe(401);
        expect(response.body.message).toBe("Nome utente o password non validi");
    });

    describe("nel registro delle azioni", () => {
        const subjectOfLogin = async (username: string) => {
            let locals: Record<string, unknown> = {};
            const app = express();
            app.use((_req, res, next) => {
                locals = res.locals;
                next();
            });
            app.use(buildApp());
            await request(app).post("/api/auth/login").send({ username, password: "sbagliata" });
            return locals.auditSubject;
        };

        it("riporta il nome tentato solo se l'account esiste: potrebbe essere una password", async () => {
            vi.mocked(login).mockRejectedValue(new ApiError("Nome utente o password non validi", 401));

            vi.mocked(usernameExists).mockResolvedValue(true);
            expect(await subjectOfLogin("mario")).toBe("«mario»");

            vi.mocked(usernameExists).mockResolvedValue(false);
            expect(await subjectOfLogin("Segreta-1!")).toBe("(utente inesistente)");
        });

        it("non legge il database per un tentativo già bloccato", async () => {
            vi.mocked(login).mockRejectedValue(new ApiError("Troppi tentativi", 429));

            expect(await subjectOfLogin("mario")).toBe("(troppi tentativi)");
            expect(usernameExists).not.toHaveBeenCalled();
        });
    });
});

describe("POST /api/auth/login/2fa", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("consegna il cookie di sessione quando il codice è giusto", async () => {
        vi.mocked(completeTwoFactorLogin).mockResolvedValue({
            status: "authenticated",
            token: "token-dopo-2fa",
            expiresAt: new Date(),
            user: publicUser,
        });

        const response = await request(buildApp())
            .post("/api/auth/login/2fa")
            .send({ challengeId: "abc123", code: "123456" });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ username: "mario", twoFactorEnabled: true });
        expect(sessionCookieOf(response)).toContain(sessionCookie("token-dopo-2fa"));
    });

    it("risponde 401 senza cookie quando il codice è sbagliato", async () => {
        vi.mocked(completeTwoFactorLogin).mockRejectedValue(new ApiError("Codice non valido", 401));

        const response = await request(buildApp())
            .post("/api/auth/login/2fa")
            .send({ challengeId: "abc123", code: "000000" });

        expect(response.status).toBe(401);
        expect(response.body.message).toBe("Codice non valido");
        expect(sessionCookieOf(response)).toBeUndefined();
    });

    /**
     * 401 e 410 non sono intercambiabili: sul primo il client lascia riprovare il codice,
     * sul secondo riporta alla password perché non c'è più niente da verificare. È il
     * contratto su cui `LoginPage` decide, e distinguerlo dal testo del messaggio — che è
     * scritto per le persone — sarebbe fragile alla prima riformulazione.
     */
    it("distingue con un 410 il challenge esaurito, che obbliga a ripartire dalla password", async () => {
        vi.mocked(completeTwoFactorLogin).mockRejectedValue(
            new ApiError("Troppi codici errati. Ripeti l'accesso.", 410)
        );

        const response = await request(buildApp())
            .post("/api/auth/login/2fa")
            .send({ challengeId: "abc123", code: "000000" });

        expect(response.status).toBe(410);
        expect(response.body.message).toBe("Troppi codici errati. Ripeti l'accesso.");
    });

    it("rifiuta la richiesta senza challenge prima di arrivare al servizio", async () => {
        const response = await request(buildApp()).post("/api/auth/login/2fa").send({ code: "123456" });

        expect(response.status).toBe(400);
        expect(completeTwoFactorLogin).not.toHaveBeenCalled();
    });
});

describe("rotte di gestione del proprio secondo fattore", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("richiede una sessione", async () => {
        const response = await request(buildApp()).post("/api/auth/2fa/setup").send({ password: "segreta1!" });

        expect(response.status).toBe(401);
        expect(startTwoFactorSetup).not.toHaveBeenCalled();
    });

    /**
     * `requirePasswordChangeCompleted` è montato su `/api` *dopo* questo router, quindi le
     * rotte di autenticazione ne sono esenti per costruzione — giusto per login e cambio
     * password, sbagliato qui. La guardia è ripetuta a mano nel router, e questo test è
     * l'unica cosa che se ne accorgerebbe se sparisse.
     */
    it("non lascia configurare la 2FA finché la password imposta non è stata cambiata", async () => {
        vi.mocked(getSessionUser).mockResolvedValue({ ...publicUser, mustChangePassword: true });

        const response = await request(buildApp())
            .post("/api/auth/2fa/setup")
            .set("Cookie", sessionCookie("un-token"))
            .send({ password: "segreta1!" });

        expect(response.status).toBe(403);
        expect(startTwoFactorSetup).not.toHaveBeenCalled();
    });

    it("restituisce lo stato a chi ha una sessione valida", async () => {
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);
        vi.mocked(getTwoFactorStatus).mockResolvedValue({ enabled: true, remainingRecoveryCodes: 6 });

        const response = await request(buildApp()).get("/api/auth/2fa").set("Cookie", sessionCookie("un-token"));

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ enabled: true, remainingRecoveryCodes: 6 });
        expect(getTwoFactorStatus).toHaveBeenCalledWith(publicUser.id);
    });

    // Il segreto e il QR escono da `/2fa/setup` e da nessun'altra parte: nessuna rotta di
    // lettura deve poterli restituire, nemmeno all'admin.
    it("consegna QR e segreto solo a chi ha appena dato la propria password", async () => {
        vi.mocked(getSessionUser).mockResolvedValue({ ...publicUser, twoFactorEnabled: false });
        vi.mocked(startTwoFactorSetup).mockResolvedValue({
            secretBase32: "GEZDGNBVGY3TQOJQ",
            otpauthUri: "otpauth://totp/EasyLab:mario?secret=GEZDGNBVGY3TQOJQ&issuer=EasyLab",
            qrDataUrl: "data:image/png;base64,AAAA",
        });

        const response = await request(buildApp())
            .post("/api/auth/2fa/setup")
            .set("Cookie", sessionCookie("un-token"))
            .send({ password: "segreta1!" });

        expect(response.status).toBe(200);
        expect(response.body.qrDataUrl).toMatch(/^data:image\/png;base64,/);
        expect(startTwoFactorSetup).toHaveBeenCalledWith(publicUser.id, "segreta1!");
    });

    it("non accetta la configurazione senza password", async () => {
        vi.mocked(getSessionUser).mockResolvedValue({ ...publicUser, twoFactorEnabled: false });

        const response = await request(buildApp())
            .post("/api/auth/2fa/setup")
            .set("Cookie", sessionCookie("un-token"))
            .send({});

        expect(response.status).toBe(400);
        expect(startTwoFactorSetup).not.toHaveBeenCalled();
    });
});

describe("POST /api/auth/login/2fa: risultato inatteso dal servizio", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    /** Irraggiungibile oggi, ma se il servizio cambiasse non deve nascere un cookie vuoto. */
    it("risponde 401 senza cookie se il servizio non autentica", async () => {
        vi.mocked(completeTwoFactorLogin).mockResolvedValue({ status: "twoFactorRequired", challengeId: "altro" });

        const response = await request(buildApp())
            .post("/api/auth/login/2fa")
            .send({ challengeId: "abc123", code: "123456" });

        expect(response.status).toBe(401);
        expect(sessionCookieOf(response)).toBeUndefined();
    });
});

describe("POST /api/auth/logout", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("cancella la sessione del cookie e svuota il cookie", async () => {
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);

        const response = await request(buildApp()).post("/api/auth/logout").set("Cookie", sessionCookie("un-token"));

        expect(response.status).toBe(204);
        expect(deleteSession).toHaveBeenCalledWith("un-token");
        expect(sessionCookieOf(response)).toMatch(new RegExp(`^${sessionCookieName}=;`));
    });

    it("senza sessione risponde 401 e non cancella niente", async () => {
        const response = await request(buildApp()).post("/api/auth/logout");

        expect(response.status).toBe(401);
        expect(deleteSession).not.toHaveBeenCalled();
    });
});

describe("GET /api/auth/me", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("restituisce l'utente della sessione", async () => {
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);

        const response = await request(buildApp()).get("/api/auth/me").set("Cookie", sessionCookie("un-token"));

        expect(response.status).toBe(200);
        expect(response.body).toEqual(publicUser);
    });

    it("con una sessione scaduta risponde 401 e svuota il cookie", async () => {
        vi.mocked(getSessionUser).mockResolvedValue(null);

        const response = await request(buildApp()).get("/api/auth/me").set("Cookie", sessionCookie("scaduto"));

        expect(response.status).toBe(401);
        expect(sessionCookieOf(response)).toMatch(new RegExp(`^${sessionCookieName}=;`));
    });
});

describe("PUT /api/auth/password", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    /** È la rotta che sblocca il primo accesso: deve restare raggiungibile a chi deve cambiare password. */
    it("resta raggiungibile a chi ha la password da cambiare, e passa la sessione corrente al servizio", async () => {
        vi.mocked(getSessionUser).mockResolvedValue({ ...publicUser, mustChangePassword: true });

        const response = await request(buildApp())
            .put("/api/auth/password")
            .set("Cookie", sessionCookie("un-token"))
            .send({ currentPassword: "vecchia", newPassword: "Nuova-password-1!" });

        expect(response.status).toBe(204);
        expect(changeOwnPassword).toHaveBeenCalledWith(publicUser.id, "vecchia", "Nuova-password-1!", "un-token");
    });

    it("rifiuta una nuova password fuori dalle regole prima di arrivare al servizio", async () => {
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);

        const response = await request(buildApp())
            .put("/api/auth/password")
            .set("Cookie", sessionCookie("un-token"))
            .send({ currentPassword: "vecchia", newPassword: "corta" });

        expect(response.status).toBe(400);
        expect(changeOwnPassword).not.toHaveBeenCalled();
    });

    it("propaga l'errore del servizio sulla password attuale sbagliata", async () => {
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);
        vi.mocked(changeOwnPassword).mockRejectedValue(new ApiError("La password attuale non è corretta", 400));

        const response = await request(buildApp())
            .put("/api/auth/password")
            .set("Cookie", sessionCookie("un-token"))
            .send({ currentPassword: "sbagliata", newPassword: "Nuova-password-1!" });

        expect(response.status).toBe(400);
        expect(response.body.message).toBe("La password attuale non è corretta");
    });

    it("senza sessione risponde 401", async () => {
        const response = await request(buildApp())
            .put("/api/auth/password")
            .send({ currentPassword: "vecchia", newPassword: "Nuova-password-1!" });

        expect(response.status).toBe(401);
        expect(changeOwnPassword).not.toHaveBeenCalled();
    });
});

describe("le proprie sessioni", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);
    });

    it("elenca le sessioni dell'utente della sessione corrente, non un id passato dal chiamante", async () => {
        vi.mocked(listSessionsForUser).mockResolvedValue([]);

        const response = await request(buildApp()).get("/api/auth/sessions").set("Cookie", sessionCookie("un-token"));

        expect(response.status).toBe(200);
        expect(listSessionsForUser).toHaveBeenCalledWith(publicUser.id, "un-token");
    });

    it("senza sessione risponde 401", async () => {
        const response = await request(buildApp()).get("/api/auth/sessions");

        expect(response.status).toBe(401);
        expect(listSessionsForUser).not.toHaveBeenCalled();
    });

    it("revoca una propria sessione", async () => {
        const sessionId = "a".repeat(64);

        const response = await request(buildApp())
            .delete(`/api/auth/sessions/${sessionId}`)
            .set("Cookie", sessionCookie("un-token"));

        expect(response.status).toBe(204);
        expect(revokeSession).toHaveBeenCalledWith(publicUser.id, sessionId);
    });

    it("rifiuta un id di sessione che non è uno sha256 esadecimale", async () => {
        const response = await request(buildApp())
            .delete("/api/auth/sessions/non-un-hash")
            .set("Cookie", sessionCookie("un-token"));

        expect(response.status).toBe(400);
        expect(revokeSession).not.toHaveBeenCalled();
    });
});

describe("attivazione, disattivazione e codici di recupero", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);
    });

    /**
     * L'admin a cui la 2FA è imposta passa proprio da qui per configurarla: se queste rotte
     * avessero anche `requireTwoFactorSetupCompleted` resterebbe chiuso fuori per sempre.
     */
    it("lascia confermare la 2FA all'admin a cui è imposta, passando la sessione corrente", async () => {
        vi.mocked(getSessionUser).mockResolvedValue({
            ...publicUser,
            isAdmin: true,
            twoFactorEnabled: false,
            twoFactorSetupRequired: true,
        });
        vi.mocked(confirmTwoFactorSetup).mockResolvedValue({ recoveryCodes: ["ABCD2345"] });

        const response = await request(buildApp())
            .post("/api/auth/2fa/enable")
            .set("Cookie", sessionCookie("un-token"))
            .send({ code: "123456" });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ recoveryCodes: ["ABCD2345"] });
        expect(confirmTwoFactorSetup).toHaveBeenCalledWith(publicUser.id, "123456", "un-token");
    });

    it("la conferma senza codice non arriva al servizio", async () => {
        const response = await request(buildApp())
            .post("/api/auth/2fa/enable")
            .set("Cookie", sessionCookie("un-token"))
            .send({ code: "   " });

        expect(response.status).toBe(400);
        expect(confirmTwoFactorSetup).not.toHaveBeenCalled();
    });

    it("la disattivazione chiede password e codice, e risponde 204", async () => {
        const response = await request(buildApp())
            .delete("/api/auth/2fa")
            .set("Cookie", sessionCookie("un-token"))
            .send({ password: "segreta1!", code: "123456" });

        expect(response.status).toBe(204);
        expect(disableTwoFactor).toHaveBeenCalledWith(publicUser.id, "segreta1!", "123456");
    });

    it("la disattivazione con la sola password non arriva al servizio", async () => {
        const response = await request(buildApp())
            .delete("/api/auth/2fa")
            .set("Cookie", sessionCookie("un-token"))
            .send({ password: "segreta1!" });

        expect(response.status).toBe(400);
        expect(disableTwoFactor).not.toHaveBeenCalled();
    });

    it("rigenera i codici di recupero con password e codice", async () => {
        vi.mocked(regenerateRecoveryCodes).mockResolvedValue({ recoveryCodes: ["ZXCV2345", "QWER6789"] });

        const response = await request(buildApp())
            .post("/api/auth/2fa/recovery-codes")
            .set("Cookie", sessionCookie("un-token"))
            .send({ password: "segreta1!", code: "123456" });

        expect(response.status).toBe(200);
        expect(response.body.recoveryCodes).toHaveLength(2);
        expect(regenerateRecoveryCodes).toHaveBeenCalledWith(publicUser.id, "segreta1!", "123456");
    });

    it("non accetta campi in più nel corpo", async () => {
        const response = await request(buildApp())
            .post("/api/auth/2fa/recovery-codes")
            .set("Cookie", sessionCookie("un-token"))
            .send({ password: "segreta1!", code: "123456", userId: 1 });

        expect(response.status).toBe(400);
        expect(regenerateRecoveryCodes).not.toHaveBeenCalled();
    });

    it("chi deve ancora cambiare password non può disattivare la 2FA", async () => {
        vi.mocked(getSessionUser).mockResolvedValue({ ...publicUser, mustChangePassword: true });

        const response = await request(buildApp())
            .delete("/api/auth/2fa")
            .set("Cookie", sessionCookie("un-token"))
            .send({ password: "segreta1!", code: "123456" });

        expect(response.status).toBe(403);
        expect(disableTwoFactor).not.toHaveBeenCalled();
    });
});

describe("identità del dispositivo", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    const deviceCookieOf = (response: request.Response) =>
        (response.headers["set-cookie"] as unknown as string[] | undefined)?.find((cookie) =>
            cookie.startsWith(`${deviceCookieName}=`)
        );

    const authenticated = () =>
        vi.mocked(login).mockResolvedValue({
            status: "authenticated",
            token: "un-token",
            expiresAt: new Date("2030-01-08T10:00:00Z"),
            user: { ...publicUser, twoFactorEnabled: false },
        });

    it("al primo accesso crea l'identità, la passa al servizio e la consegna in un cookie di lunga durata", async () => {
        authenticated();

        const response = await request(buildApp())
            .post("/api/auth/login")
            .send({ username: "mario", password: "segreta1!" });

        const deviceId = vi.mocked(login).mock.calls[0][4];
        expect(deviceId).toMatch(/^[0-9a-f]{32}$/);
        expect(deviceCookieOf(response)).toContain(`${deviceCookieName}=${deviceId}`);
        expect(deviceCookieOf(response)).toContain("HttpOnly");
        expect(deviceCookieOf(response)).toMatch(/Max-Age=\d{8}/);
    });

    it("riusa quella già nel cookie, così il nome dato al dispositivo sopravvive ai login", async () => {
        authenticated();
        const known = "a".repeat(32);

        const response = await request(buildApp())
            .post("/api/auth/login")
            .set("Cookie", `${deviceCookieName}=${known}`)
            .send({ username: "mario", password: "segreta1!" });

        expect(vi.mocked(login).mock.calls[0][4]).toBe(known);
        expect(deviceCookieOf(response)).toContain(`${deviceCookieName}=${known}`);
    });

    it("scarta un cookie che non ha la forma di un'identità: arriva dal client", async () => {
        authenticated();

        await request(buildApp())
            .post("/api/auth/login")
            .set("Cookie", `${deviceCookieName}=non-valido'; DROP`)
            .send({ username: "mario", password: "segreta1!" });

        expect(vi.mocked(login).mock.calls[0][4]).toMatch(/^[0-9a-f]{32}$/);
    });

    it("non consegna il cookie quando manca ancora il secondo fattore né quando l'accesso fallisce", async () => {
        vi.mocked(login).mockResolvedValue({ status: "twoFactorRequired", challengeId: "abc123" });

        const pending = await request(buildApp())
            .post("/api/auth/login")
            .send({ username: "mario", password: "segreta1!" });

        expect(deviceCookieOf(pending)).toBeUndefined();

        vi.mocked(login).mockRejectedValue(new ApiError("Nome utente o password non validi", 401));
        const failed = await request(buildApp()).post("/api/auth/login").send({ username: "mario", password: "x" });

        expect(deviceCookieOf(failed)).toBeUndefined();
    });

    it("il secondo passo della 2FA passa la stessa identità al servizio e la consegna", async () => {
        vi.mocked(completeTwoFactorLogin).mockResolvedValue({
            status: "authenticated",
            token: "un-token",
            expiresAt: new Date("2030-01-08T10:00:00Z"),
            user: publicUser,
        });
        const known = "b".repeat(32);

        const response = await request(buildApp())
            .post("/api/auth/login/2fa")
            .set("Cookie", `${deviceCookieName}=${known}`)
            .send({ challengeId: "abc123", code: "123456" });

        expect(vi.mocked(completeTwoFactorLogin).mock.calls[0][4]).toBe(known);
        expect(deviceCookieOf(response)).toContain(`${deviceCookieName}=${known}`);
    });

    describe("PUT /api/auth/device-name", () => {
        it("dà il nome al dispositivo della sessione in uso", async () => {
            vi.mocked(getSessionUser).mockResolvedValue(publicUser);

            const response = await request(buildApp())
                .put("/api/auth/device-name")
                .set("Cookie", sessionCookie("un-token"))
                .send({ name: "  Portatile del banco " });

            expect(response.status).toBe(204);
            expect(setDeviceName).toHaveBeenCalledWith(1, "un-token", "Portatile del banco");
        });

        it.each([[""], ["   "], [null]])("con %j toglie il nome", async (name) => {
            vi.mocked(getSessionUser).mockResolvedValue(publicUser);

            await request(buildApp())
                .put("/api/auth/device-name")
                .set("Cookie", sessionCookie("un-token"))
                .send({ name });

            expect(setDeviceName).toHaveBeenCalledWith(1, "un-token", null);
        });

        it("rifiuta un nome troppo lungo e chi non ha fatto l'accesso", async () => {
            vi.mocked(getSessionUser).mockResolvedValue(publicUser);

            const tooLong = await request(buildApp())
                .put("/api/auth/device-name")
                .set("Cookie", sessionCookie("un-token"))
                .send({ name: "x".repeat(61) });
            const anonymous = await request(buildApp()).put("/api/auth/device-name").send({ name: "Banco" });

            expect(tooLong.status).toBe(400);
            expect(anonymous.status).toBe(401);
            expect(setDeviceName).not.toHaveBeenCalled();
        });
    });
});

describe("preferenze dell'interfaccia", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getSessionUser).mockResolvedValue(publicUser);
    });

    it("le legge per l'utente della sessione, mai per un id passato dal client", async () => {
        vi.mocked(getUserPreferences).mockResolvedValue({ "vite-ui-theme": "dark" });

        const response = await request(buildApp())
            .get("/api/auth/preferences?userId=99")
            .set("Cookie", sessionCookie("un-token"));

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ preferences: { "vite-ui-theme": "dark" } });
        expect(getUserPreferences).toHaveBeenCalledWith(1);
    });

    it("le salva con set e remove e risponde con il risultato dell'unione", async () => {
        vi.mocked(patchUserPreferences).mockResolvedValue({ "vite-ui-theme": "dark" });

        const response = await request(buildApp())
            .patch("/api/auth/preferences")
            .set("Cookie", sessionCookie("un-token"))
            .send({ set: { "vite-ui-theme": "dark" }, remove: ["easylab-web-font-size"] });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ preferences: { "vite-ui-theme": "dark" } });
        expect(patchUserPreferences).toHaveBeenCalledWith(1, {
            set: { "vite-ui-theme": "dark" },
            remove: ["easylab-web-font-size"],
        });
    });

    it.each([
        ["una chiave fuori dalla whitelist", { set: { "notifications-dismissed": "[]" } }],
        ["una chiave da rimuovere fuori dalla whitelist", { remove: ["altro"] }],
        ["un campo sconosciuto", { set: {}, extra: 1 }],
        ["un valore che non è una stringa", { set: { "vite-ui-theme": 1 } }],
        ["un valore sopra i 4 KB", { set: { "easylab-web-table-column-order:x": "a".repeat(4097) } }],
    ])("rifiuta %s", async (_label, body) => {
        const response = await request(buildApp())
            .patch("/api/auth/preferences")
            .set("Cookie", sessionCookie("un-token"))
            .send(body);

        expect(response.status).toBe(400);
        expect(patchUserPreferences).not.toHaveBeenCalled();
    });

    it("chiede l'accesso", async () => {
        const read = await request(buildApp()).get("/api/auth/preferences");
        const write = await request(buildApp()).patch("/api/auth/preferences").send({ set: {} });

        expect(read.status).toBe(401);
        expect(write.status).toBe(401);
    });
});
