import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { PHONE_INVALID_MESSAGE } from "./phone";

// Tutti i servizi sono mockati: qui interessano soltanto i permessi e la validazione
// delle rotte, non cosa fanno backup, log o impostazioni una volta autorizzati.
vi.mock("../services/backupManager", () => ({
    exportBackupKey: vi.fn().mockResolvedValue("ab".repeat(32)),
    getBackupDumpPath: vi.fn(),
    getBackupSettings: vi.fn().mockResolvedValue({}),
    listBackupDumps: vi.fn().mockResolvedValue([]),
    restoreBackupFromExisting: vi.fn(),
    restoreBackupFromUpload: vi.fn(),
    testSmbConnection: vi.fn(),
    updateBackupSettings: vi.fn(),
    refreshBackupSchedule: vi.fn(),
}));
vi.mock("../services/backupRun", () => ({
    startBackupRun: vi.fn(),
    getBackupRun: vi.fn(),
}));
// `canonicalTimeZone` resta quello vero: la rotta lo usa per validare il fuso.
vi.mock("../services/companyManager", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../services/companyManager")>()),
    getCompanySettings: vi.fn().mockResolvedValue({ name: "EasyLab", timeZone: "Europe/Rome" }),
    updateCompanySettings: vi.fn(),
}));
vi.mock("../services/emailManager", () => ({
    getEmailSettings: vi.fn().mockResolvedValue({}),
    sendEmail: vi.fn(),
    testEmailConnection: vi.fn(),
    updateEmailSettings: vi.fn(),
}));
vi.mock("../services/alertEmail", () => ({ getAlertRecipient: vi.fn() }));
vi.mock("../services/jobsOverview", () => ({ getJobsOverview: vi.fn().mockResolvedValue([]) }));
vi.mock("../db/queries/emailLog", () => ({
    getEmailLogById: vi.fn(),
    listEmailLog: vi.fn().mockResolvedValue({ items: [], totalItems: 0 }),
}));
vi.mock("../services/setupChecklist", () => ({
    getSetupChecklist: vi.fn().mockResolvedValue({ steps: [{ key: "company", done: false }], dismissed: false }),
    dismissSetupChecklist: vi.fn(),
    markCompanySaved: vi.fn(),
}));
vi.mock("../services/logoManager", () => ({
    getLogoStatus: vi.fn().mockResolvedValue({ hasCustomLogo: false, updatedAt: null }),
    resetLogo: vi.fn(),
    saveLogo: vi.fn(),
}));
vi.mock("../services/logManager", () => ({
    getLogFilePath: vi.fn(),
    getLogRetentionDays: vi.fn().mockResolvedValue(7),
    listLogFiles: vi.fn().mockResolvedValue([]),
    listRecentFailedLogins: vi.fn().mockResolvedValue([]),
    readLogEntries: vi.fn().mockResolvedValue([]),
    setLogRetentionDays: vi.fn(),
}));
vi.mock("../services/purchaseRetention", () => ({
    getPurchaseHistoryDays: vi.fn().mockResolvedValue(90),
    setPurchaseHistoryDays: vi.fn(),
}));
vi.mock("../services/statusColors", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../services/statusColors")>()),
    getStatusColors: vi.fn(),
    setStatusColors: vi.fn(),
}));
vi.mock("../services/systemStatus", () => ({
    getSystemStatus: vi.fn().mockResolvedValue({
        disks: [
            { key: "data", label: "Disco del server", totalBytes: 1000, usedBytes: 450, freeBytes: 500, low: false },
        ],
        databaseSizeBytes: 42,
        checkedAt: "2026-10-16T10:00:00.000Z",
    }),
}));
vi.mock("../services/authManager", () => ({
    assertOwnPassword: vi.fn(),
}));
vi.mock("../services/updateManager", () => ({
    getUpdateStatus: vi.fn().mockResolvedValue({
        state: "idle",
        phase: null,
        build: null,
        currentCommit: "a1b2c3d",
        lastError: "Aggiornamento fallito (exit 1)",
        log: "=== git fetch ===",
    }),
    requestUpdateCheck: vi.fn(),
}));
vi.mock("../services/updateSchedule", () => ({
    getScheduledAt: vi.fn().mockResolvedValue("2027-03-10T02:00:00.000Z"),
    getUpdateSchedule: vi.fn().mockResolvedValue({ scheduledAt: "2027-03-10T02:00:00.000Z", scheduledBy: "ivan" }),
    scheduleUpdate: vi.fn(),
    cancelScheduledUpdate: vi.fn(),
    runUpdateNow: vi.fn(),
}));

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import settingsRouter from "./settings";
import { errorHandler } from "../middleware/errorHandler";
import { ApiError } from "../services/apiError";
import {
    exportBackupKey,
    getBackupDumpPath,
    refreshBackupSchedule,
    restoreBackupFromExisting,
    restoreBackupFromUpload,
    testSmbConnection,
    updateBackupSettings,
} from "../services/backupManager";
import { getBackupRun, startBackupRun } from "../services/backupRun";
import { updateCompanySettings } from "../services/companyManager";
import { markCompanySaved } from "../services/setupChecklist";
import { getEmailLogById, listEmailLog } from "../db/queries/emailLog";
import { getAlertRecipient } from "../services/alertEmail";
import { sendEmail, testEmailConnection, updateEmailSettings } from "../services/emailManager";
import { emailSendMaxPerWindow, resetEmailSendRateLimit } from "../services/emailSendRateLimit";
import { resetLogo, saveLogo } from "../services/logoManager";
import {
    getLogFilePath,
    getLogRetentionDays,
    listRecentFailedLogins,
    readLogEntries,
    setLogRetentionDays,
} from "../services/logManager";
import { getPurchaseHistoryDays, setPurchaseHistoryDays } from "../services/purchaseRetention";
import { defaultStatusColors, getStatusColors, setStatusColors } from "../services/statusColors";
import { requestUpdateCheck } from "../services/updateManager";
import { cancelScheduledUpdate, runUpdateNow, scheduleUpdate } from "../services/updateSchedule";

import { assertOwnPassword } from "../services/authManager";

const buildApp = (isAdmin: boolean) => {
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
        req.user = {
            id: 1,
            username: "mario",
            createdAt: "",
            mustChangePassword: false,
            twoFactorEnabled: false,
            twoFactorSetupRequired: false,
            collaboratorId: null,
            active: true,
            isAdmin,
        };
        next();
    });
    app.use("/api/settings", settingsRouter);
    app.use(errorHandler);
    return app;
};

const smbBody = (path: string) => ({
    host: "nas.local",
    share: "backup",
    path,
    domain: "",
    port: 445,
    username: "easylab",
    password: "segreta",
});

describe("settings router: permessi", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // Il dump contiene gli hash delle password di tutti gli utenti: poterlo scaricare
    // equivale ad amministrare la macchina, non a consultare un'impostazione.
    it.each([
        ["get", "/api/settings/backup/download/db-backup-20260101-120000.tar.gz"],
        ["get", "/api/settings/backup/list"],
        ["post", "/api/settings/backup/key"],
        ["get", "/api/settings/logs"],
        ["get", "/api/settings/logs/retention"],
        ["put", "/api/settings/logs/retention"],
        ["put", "/api/settings/purchases/retention"],
        ["put", "/api/settings/status-colors"],
        ["get", "/api/settings/logs/failed-logins"],
        ["get", "/api/settings/email"],
        ["get", "/api/settings/email/log"],
        ["post", "/api/settings/email/log/1/resend"],
        ["post", "/api/settings/email/test-alert"],
        ["get", "/api/settings/jobs"],
        ["get", "/api/settings/update"],
        ["get", "/api/settings/system"],
        ["put", "/api/settings/company"],
        ["post", "/api/settings/backup/run"],
        ["post", "/api/settings/backup/smb/test"],
        ["post", "/api/settings/update/run"],
        ["put", "/api/settings/update/schedule"],
        ["delete", "/api/settings/update/schedule"],
        ["get", "/api/settings/setup"],
        ["post", "/api/settings/setup/dismiss"],
    ] as const)("nega a un utente non amministratore %s %s", async (method, path) => {
        const response = await request(buildApp(false))[method](path).send({});

        expect(response.status).toBe(403);
    });

    it.each([
        "/api/settings/company",
        "/api/settings/logo",
        "/api/settings/update-state",
        "/api/settings/purchases/retention",
        "/api/settings/status-colors",
    ])("lascia leggere %s a chiunque sia autenticato", async (path) => {
        const response = await request(buildApp(false)).get(path);

        expect(response.status).toBe(200);
    });

    // La rotta esiste perché ogni scheda aperta sappia se un aggiornamento è in corso: deve
    // dire quello e basta, non diventare la versione libera di /update.
    it("espone solo lo stato dell'aggiornamento, non commit, log ed errori", async () => {
        const response = await request(buildApp(false)).get("/api/settings/update-state");

        expect(response.body).toEqual({
            state: "idle",
            phase: null,
            build: null,
            scheduledAt: "2027-03-10T02:00:00.000Z",
        });
    });

    it("/update-info è leggibile da chi non è amministratore ma senza commit, errori e log", async () => {
        const response = await request(buildApp(false)).get("/api/settings/update-info");

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ state: "idle", scheduledAt: "2027-03-10T02:00:00.000Z" });
        expect(response.body).not.toHaveProperty("schedule");
        expect(response.body).not.toHaveProperty("log");
        expect(response.body).not.toHaveProperty("lastError");
        expect(response.body).not.toHaveProperty("currentCommit");
    });

    it("restituisce lo stato del sistema all'amministratore", async () => {
        const response = await request(buildApp(true)).get("/api/settings/system");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({
            disks: [
                {
                    key: "data",
                    label: "Disco del server",
                    totalBytes: 1000,
                    usedBytes: 450,
                    freeBytes: 500,
                    low: false,
                },
            ],
            databaseSizeBytes: 42,
            checkedAt: "2026-10-16T10:00:00.000Z",
        });
    });

    it("l'amministratore legge la guida dei primi passi e la chiude", async () => {
        const read = await request(buildApp(true)).get("/api/settings/setup");
        const dismiss = await request(buildApp(true)).post("/api/settings/setup/dismiss");

        expect(read.status).toBe(200);
        expect(read.body.steps).toEqual([{ key: "company", done: false }]);
        expect(dismiss.status).toBe(200);
    });

    it("lascia passare l'amministratore sulle rotte protette", async () => {
        const response = await request(buildApp(true)).get("/api/settings/logs");

        expect(response.status).toBe(200);
    });
});

describe("settings router: cartella remota SMB", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("rifiuta un percorso che smbclient interpreterebbe come comandi", async () => {
        const response = await request(buildApp(true))
            .post("/api/settings/backup/smb/test")
            .send(smbBody("backup; get payload /app/dist/index.js; echo "));

        expect(response.status).toBe(400);
        expect(testSmbConnection).not.toHaveBeenCalled();
    });

    it("rifiuta lo stesso percorso anche quando viene salvato nelle impostazioni", async () => {
        const response = await request(buildApp(true))
            .put("/api/settings/backup")
            .send({
                autoEnabled: true,
                frequencyDays: 1,
                runAt: "02:00",
                scheduleMode: "days",
                weekdays: [1, 2, 3, 4, 5, 6],
                intervalHours: 2,
                windowStart: "08:00",
                windowEnd: "20:00",
                maxBackupsToKeep: 14,
                notifyEmailOnFailure: false,
                smbEnabled: true,
                smbHost: "nas.local",
                smbShare: "backup",
                smbPath: 'x"; put /app/data/secret.key rubata; echo "',
                smbDomain: "",
                smbPort: 445,
                smbUsername: "easylab",
            });

        expect(response.status).toBe(400);
        expect(updateBackupSettings).not.toHaveBeenCalled();
    });

    it("accetta un percorso normale", async () => {
        vi.mocked(testSmbConnection).mockResolvedValue(undefined);

        const response = await request(buildApp(true))
            .post("/api/settings/backup/smb/test")
            .send(smbBody("backup/easylab"));

        expect(response.status).toBe(200);
        expect(testSmbConnection).toHaveBeenCalledOnce();
    });
});

describe("settings router: chiave di backup", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // Non è un segreto dell'app come la password SMB: l'amministratore deve poterla
    // rileggere per esportarla e conservarla altrove (vedi services/backupKey.ts). Ma è
    // la chiave che rende leggibile qualsiasi backup rubato, quindi chiede di nuovo la
    // password come il ripristino.
    it("l'amministratore può esportare la chiave di backup dopo aver confermato la password", async () => {
        const response = await request(buildApp(true)).post("/api/settings/backup/key").send({ password: "segreta" });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ key: "ab".repeat(32) });
        expect(assertOwnPassword).toHaveBeenCalledWith(1, "segreta");
    });

    it("con la password sbagliata non esporta la chiave", async () => {
        vi.mocked(assertOwnPassword).mockRejectedValueOnce(new ApiError("La password non è corretta", 400));

        const response = await request(buildApp(true)).post("/api/settings/backup/key").send({ password: "sbagliata" });

        expect(response.status).toBe(400);
        expect(exportBackupKey).not.toHaveBeenCalled();
    });

    it("senza password risponde 400", async () => {
        const response = await request(buildApp(true)).post("/api/settings/backup/key").send({});

        expect(response.status).toBe(400);
        expect(assertOwnPassword).not.toHaveBeenCalled();
    });

    it("rifiuta una chiave incollata di lunghezza sbagliata nel ripristino", async () => {
        const response = await request(buildApp(true)).post("/api/settings/backup/restore").send({
            fileName: "db-backup-20260101-120000.tar.gz",
            resetSchema: false,
            backupKey: "troppo-corta",
            password: "segreta",
        });

        expect(response.status).toBe(400);
    });
});

describe("settings router: registro delle azioni", () => {
    const entries = [
        { action: "POST /api/reports", ip: "10.0.0.1", user: "mario", error: null },
        { action: "DELETE /api/customers/3", ip: "10.0.0.2", user: "anna", error: "Vincolo di integrità" },
        { action: "PUT /api/devices/1", ip: "10.0.0.1", user: "Mario", error: null },
    ];

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(readLogEntries).mockResolvedValue(entries as never);
    });

    it("pagina le voci del giorno e calcola il numero di pagine", async () => {
        const response = await request(buildApp(true)).get("/api/settings/logs/2026-09-14?page=2&pageSize=2");

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ totalItems: 3, page: 2, pageSize: 2, totalPages: 2 });
        expect(response.body.items).toEqual([entries[2]]);
        expect(readLogEntries).toHaveBeenCalledWith("2026-09-14");
    });

    it("cerca senza distinguere maiuscole in azione, indirizzo, utente ed errore", async () => {
        const byUser = await request(buildApp(true)).get("/api/settings/logs/2026-09-14?search=MARIO");
        const byError = await request(buildApp(true)).get("/api/settings/logs/2026-09-14?search=vincolo");

        expect(byUser.body.items).toEqual([entries[0], entries[2]]);
        expect(byError.body.items).toEqual([entries[1]]);
    });

    it("un giorno senza voci ha comunque una pagina", async () => {
        vi.mocked(readLogEntries).mockResolvedValue([]);

        const response = await request(buildApp(true)).get("/api/settings/logs/2026-09-14");

        expect(response.body).toMatchObject({ items: [], totalItems: 0, page: 1, pageSize: 50, totalPages: 1 });
    });

    it("rifiuta una data che non è una data, prima di toccare il disco", async () => {
        const response = await request(buildApp(true)).get("/api/settings/logs/..%2F..%2Fetc");

        expect(response.status).toBe(400);
        expect(readLogEntries).not.toHaveBeenCalled();
    });

    it("rifiuta una pagina più grande del massimo", async () => {
        const response = await request(buildApp(true)).get("/api/settings/logs/2026-09-14?pageSize=1000000");

        expect(response.status).toBe(400);
    });
});

describe("settings router: conservazione dei log", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getLogRetentionDays).mockResolvedValue(7);
    });

    // "retention" è registrata prima di "/logs/:dayKey": senza quell'ordine finirebbe
    // interpretata come una dayKey e respinta con 400 invece di arrivare qui.
    it("legge la retention configurata senza cadere nella rotta della singola giornata", async () => {
        const response = await request(buildApp(true)).get("/api/settings/logs/retention");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ maxDays: 7 });
    });

    it("salva la nuova retention", async () => {
        vi.mocked(setLogRetentionDays).mockResolvedValue({ maxDays: 30 });

        const response = await request(buildApp(true)).put("/api/settings/logs/retention").send({ maxDays: 30 });

        expect(response.status).toBe(200);
        expect(setLogRetentionDays).toHaveBeenCalledWith(30);
        expect(response.body).toEqual({ maxDays: 30 });
    });

    it("rifiuta un valore fuori dall'intervallo 1-90 prima di chiamare il servizio", async () => {
        const response = await request(buildApp(true)).put("/api/settings/logs/retention").send({ maxDays: 91 });

        expect(response.status).toBe(400);
        expect(setLogRetentionDays).not.toHaveBeenCalled();
    });
});

describe("settings router: storico di «Da acquistare»", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getPurchaseHistoryDays).mockResolvedValue(90);
    });

    it("la lettura è aperta a chiunque sia autenticato e restituisce i giorni", async () => {
        const response = await request(buildApp(false)).get("/api/settings/purchases/retention");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ historyDays: 90 });
    });

    it("l'amministratore salva i giorni", async () => {
        vi.mocked(setPurchaseHistoryDays).mockResolvedValue({ historyDays: 30 });

        const response = await request(buildApp(true))
            .put("/api/settings/purchases/retention")
            .send({ historyDays: 30 });

        expect(response.status).toBe(200);
        expect(setPurchaseHistoryDays).toHaveBeenCalledWith(30);
        expect(response.body).toEqual({ historyDays: 30 });
    });

    it.each([0, 366, 1.5, "tanti"])("rifiuta %s prima di chiamare il servizio", async (historyDays) => {
        const response = await request(buildApp(true)).put("/api/settings/purchases/retention").send({ historyDays });

        expect(response.status).toBe(400);
        expect(setPurchaseHistoryDays).not.toHaveBeenCalled();
    });
});

describe("settings router: colori di stato", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getStatusColors).mockResolvedValue(defaultStatusColors);
    });

    it("la lettura è aperta a chiunque sia autenticato", async () => {
        const response = await request(buildApp(false)).get("/api/settings/status-colors");

        expect(response.status).toBe(200);
        expect(response.body).toEqual(defaultStatusColors);
    });

    it("l'amministratore salva una scelta", async () => {
        vi.mocked(setStatusColors).mockResolvedValue({ ...defaultStatusColors, "intervention.unpaid": "violet" });

        const response = await request(buildApp(true))
            .put("/api/settings/status-colors")
            .send({ "intervention.unpaid": "violet" });

        expect(response.status).toBe(200);
        expect(setStatusColors).toHaveBeenCalledWith({ "intervention.unpaid": "violet" });
        expect(response.body["intervention.unpaid"]).toBe("violet");
    });

    it.each([
        { "intervention.unpaid": "fucsia" },
        { "report.sconosciuto": "red" },
        { "intervention.unpaid": 3 },
        { "intervention.unpaid": null },
    ])("rifiuta %j prima di chiamare il servizio", async (body) => {
        const response = await request(buildApp(true)).put("/api/settings/status-colors").send(body);

        expect(response.status).toBe(400);
        expect(setStatusColors).not.toHaveBeenCalled();
    });
});

describe("settings router: tentativi di accesso falliti", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(listRecentFailedLogins).mockResolvedValue([]);
    });

    it("legge gli ultimi tentativi falliti, senza cadere nella rotta della singola giornata", async () => {
        const response = await request(buildApp(true)).get("/api/settings/logs/failed-logins");

        expect(response.status).toBe(200);
        expect(listRecentFailedLogins).toHaveBeenCalledWith(undefined);
    });

    it("passa il limite indicato", async () => {
        await request(buildApp(true)).get("/api/settings/logs/failed-logins?limit=5");

        expect(listRecentFailedLogins).toHaveBeenCalledWith(5);
    });

    it("rifiuta un limite fuori dall'intervallo 1-100", async () => {
        const response = await request(buildApp(true)).get("/api/settings/logs/failed-logins?limit=0");

        expect(response.status).toBe(400);
        expect(listRecentFailedLogins).not.toHaveBeenCalled();
    });
});

describe("settings router: download di log e backup", () => {
    let tempDir: string;

    beforeEach(() => {
        vi.clearAllMocks();
        tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "settings-test-"));
    });

    afterEach(() => {
        fs.rmSync(tempDir, { recursive: true, force: true });
    });

    it("scarica il log del giorno come allegato", async () => {
        const logPath = path.join(tempDir, "2026-09-14.log");
        fs.writeFileSync(logPath, "riga di log\n");
        vi.mocked(getLogFilePath).mockReturnValue(logPath);

        const response = await request(buildApp(true)).get("/api/settings/logs/2026-09-14/download");

        expect(response.status).toBe(200);
        // content-disposition 1.1 non mette le virgolette attorno a un nome fatto di soli caratteri
        // da token; entrambe le forme sono valide (RFC 6266), quindi il test non ne vincola una.
        expect(response.headers["content-disposition"]).toMatch(/^attachment; filename="?2026-09-14\.log"?$/);
    });

    it("un log che non esiste risponde 404 con un messaggio", async () => {
        vi.mocked(getLogFilePath).mockReturnValue(path.join(tempDir, "assente.log"));

        const response = await request(buildApp(true)).get("/api/settings/logs/2026-09-14/download");

        expect(response.status).toBe(404);
        expect(response.body.message).toBe("Log non trovato");
    });

    it("scarica un backup esistente con il suo nome", async () => {
        const dumpPath = path.join(tempDir, "db-backup-20260914-020000.tar.gz");
        fs.writeFileSync(dumpPath, "archivio");
        vi.mocked(getBackupDumpPath).mockResolvedValue(dumpPath);

        const response = await request(buildApp(true)).get(
            "/api/settings/backup/download/db-backup-20260914-020000.tar.gz"
        );

        expect(response.status).toBe(200);
        expect(response.headers["content-disposition"]).toContain("db-backup-20260914-020000.tar.gz");
        expect(getBackupDumpPath).toHaveBeenCalledWith("db-backup-20260914-020000.tar.gz");
    });

    it("un nome rifiutato dal servizio arriva al client con il suo stato", async () => {
        vi.mocked(getBackupDumpPath).mockRejectedValue(new ApiError("Nome file non valido", 400));

        const response = await request(buildApp(true)).get("/api/settings/backup/download/qualsiasi.txt");

        expect(response.status).toBe(400);
        expect(response.body.message).toBe("Nome file non valido");
    });

    it("un backup sparito dal disco fra il controllo e la lettura risponde 404", async () => {
        vi.mocked(getBackupDumpPath).mockResolvedValue(path.join(tempDir, "db-backup-20260914-020000.tar.gz"));

        const response = await request(buildApp(true)).get(
            "/api/settings/backup/download/db-backup-20260914-020000.tar.gz"
        );

        expect(response.status).toBe(404);
        expect(response.body.message).toBe("File di dump non trovato");
    });
});

describe("settings router: esecuzione e ripristino del backup", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("un backup lanciato a mano parte in background e risponde subito 202", async () => {
        vi.mocked(startBackupRun).mockResolvedValue({ id: 1, status: "running", phase: "export" } as never);

        const response = await request(buildApp(true)).post("/api/settings/backup/run");

        expect(response.status).toBe(202);
        expect(response.body).toMatchObject({ id: 1, status: "running" });
        expect(startBackupRun).toHaveBeenCalledOnce();
    });

    it("restituisce a che fase è il backup in corso", async () => {
        vi.mocked(getBackupRun).mockReturnValue({ id: 1, status: "running", phase: "smb" } as never);

        const response = await request(buildApp(true)).get("/api/settings/backup/run");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ run: { id: 1, status: "running", phase: "smb" } });
    });

    it("ripristina un backup esistente passando la chiave incollata", async () => {
        vi.mocked(restoreBackupFromExisting).mockResolvedValue({} as never);
        const key = "cd".repeat(32);

        const response = await request(buildApp(true)).post("/api/settings/backup/restore").send({
            fileName: " db-backup-20260101-120000.tar.gz ",
            resetSchema: true,
            backupKey: key,
            password: "segreta",
        });

        expect(response.status).toBe(200);
        expect(assertOwnPassword).toHaveBeenCalledWith(1, "segreta");
        expect(restoreBackupFromExisting).toHaveBeenCalledWith(
            "db-backup-20260101-120000.tar.gz",
            true,
            key,
            undefined
        );
    });

    /**
     * Il ripristino sostituisce il database: come le altre operazioni che non si annullano chiede
     * di nuovo la password, così una sessione rubata o una pagina che la sfrutta non bastano.
     */
    it("senza password il ripristino di un backup esistente risponde 400 e non tocca nulla", async () => {
        const response = await request(buildApp(true))
            .post("/api/settings/backup/restore")
            .send({ fileName: "db-backup-20260101-120000.tar.gz", resetSchema: false });

        expect(response.status).toBe(400);
        expect(restoreBackupFromExisting).not.toHaveBeenCalled();
    });

    it("con la password sbagliata il ripristino si ferma prima di cominciare", async () => {
        vi.mocked(assertOwnPassword).mockRejectedValueOnce(new ApiError("La password non è corretta", 400));

        const existing = await request(buildApp(true))
            .post("/api/settings/backup/restore")
            .send({ fileName: "db-backup-20260101-120000.tar.gz", resetSchema: false, password: "sbagliata" });

        vi.mocked(assertOwnPassword).mockRejectedValueOnce(new ApiError("La password non è corretta", 400));

        const upload = await request(buildApp(true))
            .post("/api/settings/backup/restore/upload")
            .field("password", "sbagliata")
            .attach("dump", Buffer.from("-- dump"), "dump.sql");

        expect(existing.status).toBe(400);
        expect(upload.status).toBe(400);
        expect(upload.body.message).toBe("La password non è corretta");
        expect(restoreBackupFromExisting).not.toHaveBeenCalled();
        expect(restoreBackupFromUpload).not.toHaveBeenCalled();
    });

    it("senza password il ripristino da file caricato risponde 400", async () => {
        const response = await request(buildApp(true))
            .post("/api/settings/backup/restore/upload")
            .attach("dump", Buffer.from("-- dump"), "dump.sql");

        expect(response.status).toBe(400);
        expect(response.body.message).toMatch(/password/);
        expect(assertOwnPassword).not.toHaveBeenCalled();
        expect(restoreBackupFromUpload).not.toHaveBeenCalled();
    });

    it("il ripristino da file caricato senza file risponde 400", async () => {
        const response = await request(buildApp(true)).post("/api/settings/backup/restore/upload");

        expect(response.status).toBe(400);
        expect(restoreBackupFromUpload).not.toHaveBeenCalled();
    });

    it("il ripristino da file caricato legge le opzioni dal form, e una chiave vuota non conta", async () => {
        vi.mocked(restoreBackupFromUpload).mockResolvedValue({} as never);

        const response = await request(buildApp(true))
            .post("/api/settings/backup/restore/upload")
            .field("resetSchema", "true")
            .field("backupKey", "   ")
            .field("password", "segreta")
            .attach("dump", Buffer.from("-- dump"), "db-backup-20260914-020000.tar.gz");

        expect(response.status).toBe(200);
        const [buffer, originalName, resetSchema, backupKey] = vi.mocked(restoreBackupFromUpload).mock.calls[0];
        expect(buffer.toString()).toBe("-- dump");
        expect(originalName).toBe("db-backup-20260914-020000.tar.gz");
        expect(resetSchema).toBe(true);
        expect(backupKey).toBeUndefined();
    });

    it('qualunque valore diverso da "true" non azzera lo schema', async () => {
        vi.mocked(restoreBackupFromUpload).mockResolvedValue({} as never);

        await request(buildApp(true))
            .post("/api/settings/backup/restore/upload")
            .field("resetSchema", "si")
            .field("password", "segreta")
            .field("backupKey", ` ${"ef".repeat(32)} `)
            .attach("dump", Buffer.from("-- dump"), "dump.sql");

        const [, , resetSchema, backupKey] = vi.mocked(restoreBackupFromUpload).mock.calls[0];
        expect(resetSchema).toBe(false);
        expect(backupKey).toBe("ef".repeat(32));
    });
});

describe("settings router: registro delle email", () => {
    const entry = {
        id: 4,
        kind: "provider" as const,
        recipient: "fornitore@example.com",
        subject: "Ore quasi finite",
        body: "Testo",
        error: "Timeout",
        link: "/contracts/3",
        sentAt: new Date("2026-12-24T10:00:00.000Z"),
    };

    beforeEach(() => {
        resetEmailSendRateLimit();
        vi.mocked(sendEmail).mockReset().mockResolvedValue(undefined);
        vi.mocked(getAlertRecipient).mockReset().mockResolvedValue("avvisi@example.com");
        vi.mocked(getEmailLogById).mockReset().mockResolvedValue([entry]);
    });

    it("elenca le email a pagine", async () => {
        const response = await request(buildApp(true)).get("/api/settings/email/log?page=2&pageSize=10");

        expect(response.body).toEqual({ items: [], totalItems: 0, page: 2, pageSize: 10, totalPages: 1 });
        expect(listEmailLog).toHaveBeenCalledWith({ page: 2, pageSize: 10 });
    });

    it("reinvia un'email al fornitore così com'era", async () => {
        const response = await request(buildApp(true)).post("/api/settings/email/log/4/resend");

        expect(response.status).toBe(200);
        expect(sendEmail).toHaveBeenCalledWith({
            kind: "provider",
            link: "/contracts/3",
            to: "fornitore@example.com",
            subject: "Ore quasi finite",
            text: "Testo",
        });
    });

    it("un avviso si reinvia all'indirizzo di oggi, non a quello di allora", async () => {
        vi.mocked(getEmailLogById).mockResolvedValue([{ ...entry, kind: "alert", recipient: "sbagliato@example.com" }]);

        await request(buildApp(true)).post("/api/settings/email/log/4/resend");

        expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: "avvisi@example.com" }));
    });

    it("rifiuta un'email a un cliente, una voce che non esiste e chi supera il tetto orario", async () => {
        vi.mocked(getEmailLogById).mockResolvedValueOnce([{ ...entry, kind: "customer", body: null }]);
        expect((await request(buildApp(true)).post("/api/settings/email/log/4/resend")).status).toBe(400);

        vi.mocked(getEmailLogById).mockResolvedValueOnce([]);
        expect((await request(buildApp(true)).post("/api/settings/email/log/4/resend")).status).toBe(404);
        expect(sendEmail).not.toHaveBeenCalled();

        for (let sent = 0; sent < emailSendMaxPerWindow; sent += 1) {
            await request(buildApp(true)).post("/api/settings/email/test-alert");
        }

        expect((await request(buildApp(true)).post("/api/settings/email/log/4/resend")).status).toBe(429);
        expect((await request(buildApp(true)).post("/api/settings/email/test-alert")).status).toBe(429);
        expect(sendEmail).toHaveBeenCalledTimes(emailSendMaxPerWindow);
    });

    it("manda l'avviso di prova, o dice che manca un indirizzo", async () => {
        const sent = await request(buildApp(true)).post("/api/settings/email/test-alert");
        expect(sent.body).toEqual({ message: "Avviso di prova inviato a avvisi@example.com" });

        vi.mocked(getAlertRecipient).mockResolvedValue("");
        const missing = await request(buildApp(true)).post("/api/settings/email/test-alert");
        expect(missing.status).toBe(400);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });
});

describe("settings router: logo, azienda, email e aggiornamento", () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it("carica il logo e risponde 201", async () => {
        vi.mocked(saveLogo).mockResolvedValue({ hasCustomLogo: true, updatedAt: "2026-09-14" } as never);

        const response = await request(buildApp(true))
            .post("/api/settings/logo")
            .attach("logo", Buffer.from("png"), "logo.png");

        expect(response.status).toBe(201);
        expect(vi.mocked(saveLogo).mock.calls[0][0].toString()).toBe("png");
    });

    it("senza file il logo risponde 400", async () => {
        const response = await request(buildApp(true)).post("/api/settings/logo");

        expect(response.status).toBe(400);
        expect(saveLogo).not.toHaveBeenCalled();
    });

    it("un logo oltre i 5 MB risponde 413 senza arrivare al servizio", async () => {
        const response = await request(buildApp(true))
            .post("/api/settings/logo")
            .attach("logo", Buffer.alloc(5 * 1024 * 1024 + 1), "enorme.png");

        expect(response.status).toBe(413);
        expect(saveLogo).not.toHaveBeenCalled();
    });

    it("toglie il logo personalizzato", async () => {
        vi.mocked(resetLogo).mockResolvedValue({ hasCustomLogo: false, updatedAt: null } as never);

        const response = await request(buildApp(true)).delete("/api/settings/logo");

        expect(response.status).toBe(200);
        expect(resetLogo).toHaveBeenCalledOnce();
    });

    it("accetta il telefono dell'azienda vuoto o valido e rifiuta uno non valido", async () => {
        vi.mocked(updateCompanySettings).mockResolvedValue({} as never);
        const body = { name: "Laboratorio", email: "", address: "" };

        const valid = await request(buildApp(true))
            .put("/api/settings/company")
            .send({ ...body, phone: " +39 081 1234567 " });
        const invalid = await request(buildApp(true))
            .put("/api/settings/company")
            .send({ ...body, phone: "081/1234567" });

        expect(valid.status).toBe(200);
        expect(updateCompanySettings).toHaveBeenCalledWith({ ...body, phone: "+39 081 1234567" });
        expect(invalid.status).toBe(400);
        expect(invalid.body.message).toBe(PHONE_INVALID_MESSAGE);
    });

    it("salva i dati dell'azienda ripuliti dagli spazi, e rifiuta un nome vuoto", async () => {
        vi.mocked(updateCompanySettings).mockResolvedValue({} as never);

        const saved = await request(buildApp(true))
            .put("/api/settings/company")
            .send({ name: " Laboratorio ", email: "", address: "", phone: "" });
        const empty = await request(buildApp(true))
            .put("/api/settings/company")
            .send({ name: "  ", email: "", address: "", phone: "" });

        expect(saved.status).toBe(200);
        expect(updateCompanySettings).toHaveBeenCalledWith({ name: "Laboratorio", email: "", address: "", phone: "" });
        expect(empty.status).toBe(400);
    });

    it("il primo salvataggio dei dati azienda spunta il passo della guida, un rifiuto no", async () => {
        vi.mocked(updateCompanySettings).mockResolvedValue({} as never);

        await request(buildApp(true))
            .put("/api/settings/company")
            .send({ name: " ", email: "", address: "", phone: "" });
        expect(markCompanySaved).not.toHaveBeenCalled();

        await request(buildApp(true))
            .put("/api/settings/company")
            .send({ name: "Laboratorio", email: "", address: "", phone: "" });
        expect(markCompanySaved).toHaveBeenCalledOnce();
    });

    it("accetta un fuso orario valido e rifiuta uno inventato", async () => {
        vi.mocked(updateCompanySettings).mockResolvedValue({ timeZone: "Europe/Rome" } as never);
        const body = { name: "Laboratorio", email: "", address: "", phone: "" };

        const valid = await request(buildApp(true))
            .put("/api/settings/company")
            .send({ ...body, timeZone: "Europe/Rome" });
        const invented = await request(buildApp(true))
            .put("/api/settings/company")
            .send({ ...body, timeZone: "Europa/Roma" });

        expect(valid.status).toBe(200);
        expect(invented.status).toBe(400);
        expect(updateCompanySettings).toHaveBeenCalledTimes(1);
        // Stesso fuso di prima: il prossimo backup resta dov'era.
        expect(refreshBackupSchedule).not.toHaveBeenCalled();
    });

    it("se il fuso cambia ricalcola il prossimo backup, partendo dal fuso precedente", async () => {
        vi.mocked(updateCompanySettings).mockResolvedValue({ timeZone: "Asia/Tokyo" } as never);

        const response = await request(buildApp(true))
            .put("/api/settings/company")
            .send({ name: "Laboratorio", email: "", address: "", phone: "", timeZone: "Asia/Tokyo" });

        expect(response.status).toBe(200);
        expect(refreshBackupSchedule).toHaveBeenCalledWith("Europe/Rome");
    });

    const emailBody = {
        enabled: true,
        host: "smtp.example.com",
        port: 587,
        secure: false,
        username: "lab",
        fromName: "Laboratorio",
        fromEmail: "lab@example.com",
        alertEmail: "tecnico@example.com",
    };

    it("salva le impostazioni email, senza obbligare a reinserire la password", async () => {
        vi.mocked(updateEmailSettings).mockResolvedValue({} as never);

        const response = await request(buildApp(true)).put("/api/settings/email").send(emailBody);

        expect(response.status).toBe(200);
        expect(updateEmailSettings).toHaveBeenCalledWith(emailBody);
    });

    it("rifiuta campi sconosciuti nelle impostazioni email", async () => {
        const response = await request(buildApp(true))
            .put("/api/settings/email")
            .send({ ...emailBody, smtpCommand: "x" });

        expect(response.status).toBe(400);
        expect(updateEmailSettings).not.toHaveBeenCalled();
    });

    /**
     * Q4: prima il mittente delle impostazioni email non aveva nessun controllo di formato qui
     * (lo faceva solo `updateEmailSettings` con una regex permissiva), mentre "Invia prova"
     * (emailTestSchema, sotto) già usava `.email()` di zod. Un indirizzo poteva quindi passare
     * da "Salva" ed essere rifiutato da "Invia prova".
     */
    it("rifiuta un mittente non valido nelle impostazioni email, come già fa 'Invia prova'", async () => {
        const response = await request(buildApp(true))
            .put("/api/settings/email")
            .send({ ...emailBody, fromEmail: "non-una-mail" });

        expect(response.status).toBe(400);
        expect(updateEmailSettings).not.toHaveBeenCalled();
    });

    it("accetta un mittente vuoto nelle impostazioni email (non ancora compilate)", async () => {
        vi.mocked(updateEmailSettings).mockResolvedValue({} as never);

        const response = await request(buildApp(true))
            .put("/api/settings/email")
            .send({ ...emailBody, fromEmail: "" });

        expect(response.status).toBe(200);
        expect(updateEmailSettings).toHaveBeenCalledWith(expect.objectContaining({ fromEmail: "" }));
    });

    it("rifiuta un'email per gli avvisi non valida nelle impostazioni email", async () => {
        const response = await request(buildApp(true))
            .put("/api/settings/email")
            .send({ ...emailBody, alertEmail: "non-una-mail" });

        expect(response.status).toBe(400);
        expect(updateEmailSettings).not.toHaveBeenCalled();
    });

    it("accetta un'email per gli avvisi vuota (ricade sull'email dell'azienda)", async () => {
        vi.mocked(updateEmailSettings).mockResolvedValue({} as never);

        const response = await request(buildApp(true))
            .put("/api/settings/email")
            .send({ ...emailBody, alertEmail: "" });

        expect(response.status).toBe(200);
        expect(updateEmailSettings).toHaveBeenCalledWith(expect.objectContaining({ alertEmail: "" }));
    });

    it("accetta un corpo senza l'email per gli avvisi, come quello di una scheda aperta prima dell'aggiornamento", async () => {
        vi.mocked(updateEmailSettings).mockResolvedValue({} as never);
        const { alertEmail: _alertEmail, ...oldBody } = emailBody;

        const response = await request(buildApp(true)).put("/api/settings/email").send(oldBody);

        expect(response.status).toBe(200);
        expect(updateEmailSettings).toHaveBeenCalledWith(oldBody);
    });

    it("la mail di prova conferma l'indirizzo a cui è partita", async () => {
        vi.mocked(testEmailConnection).mockResolvedValue(undefined as never);

        const response = await request(buildApp(true))
            .post("/api/settings/email/test")
            .send({ ...emailBody, enabled: undefined, alertEmail: undefined, password: "segreta" });

        expect(response.status).toBe(200);
        expect(response.body.message).toBe("Email di prova inviata con successo a lab@example.com");
    });

    it("la mail di prova accetta una richiesta senza password: la risolve il server", async () => {
        vi.mocked(testEmailConnection).mockResolvedValue(undefined as never);

        const response = await request(buildApp(true))
            .post("/api/settings/email/test")
            .send({ ...emailBody, enabled: undefined, alertEmail: undefined, password: undefined });

        expect(response.status).toBe(200);
        expect(testEmailConnection).toHaveBeenCalledWith(expect.not.objectContaining({ password: expect.anything() }));
    });

    it("la mail di prova rifiuta un mittente che non è un indirizzo", async () => {
        const response = await request(buildApp(true))
            .post("/api/settings/email/test")
            .send({
                ...emailBody,
                enabled: undefined,
                alertEmail: undefined,
                password: "segreta",
                fromEmail: "non-una-mail",
            });

        expect(response.status).toBe(400);
        expect(testEmailConnection).not.toHaveBeenCalled();
    });

    it("avvio e controllo dell'aggiornamento rispondono 202: il lavoro prosegue sull'host", async () => {
        vi.mocked(runUpdateNow).mockResolvedValue({ state: "requested" } as never);
        vi.mocked(requestUpdateCheck).mockResolvedValue({ state: "checking" } as never);

        const run = await request(buildApp(true)).post("/api/settings/update/run");
        const check = await request(buildApp(true)).post("/api/settings/update/check");

        expect(run.status).toBe(202);
        expect(check.status).toBe(202);
        expect(runUpdateNow).toHaveBeenCalledOnce();
        expect(requestUpdateCheck).toHaveBeenCalledOnce();
    });

    it("/update include la programmazione per l'amministratore", async () => {
        const response = await request(buildApp(true)).get("/api/settings/update");

        expect(response.body.schedule).toEqual({ scheduledAt: "2027-03-10T02:00:00.000Z", scheduledBy: "ivan" });
    });

    it("programma l'aggiornamento passando data, ora e utente", async () => {
        vi.mocked(scheduleUpdate).mockResolvedValue({ scheduledAt: "2027-03-10T02:00:00.000Z" } as never);

        const response = await request(buildApp(true))
            .put("/api/settings/update/schedule")
            .send({ date: "2027-03-10", time: "03:00" });

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ scheduledAt: "2027-03-10T02:00:00.000Z" });
        expect(scheduleUpdate).toHaveBeenCalledWith({ date: "2027-03-10", time: "03:00" }, "mario");
    });

    it.each([
        [{ date: "10/03/2027", time: "03:00" }],
        [{ date: "2027-03-10", time: "3am" }],
        [{ date: "2027-03-10" }],
        [{ date: "2027-03-10", time: "03:00", extra: 1 }],
    ])("rifiuta una programmazione con corpo non valido %j", async (body) => {
        const response = await request(buildApp(true)).put("/api/settings/update/schedule").send(body);

        expect(response.status).toBe(400);
        expect(scheduleUpdate).not.toHaveBeenCalled();
    });

    it("riporta al client il motivo del rifiuto del servizio", async () => {
        vi.mocked(scheduleUpdate).mockRejectedValue(new ApiError("Un aggiornamento è già in corso", 409));

        const response = await request(buildApp(true))
            .put("/api/settings/update/schedule")
            .send({ date: "2027-03-10", time: "03:00" });

        expect(response.status).toBe(409);
        expect(response.body.message).toBe("Un aggiornamento è già in corso");
    });

    it("annulla la programmazione", async () => {
        vi.mocked(cancelScheduledUpdate).mockResolvedValue({ scheduledAt: null } as never);

        const response = await request(buildApp(true)).delete("/api/settings/update/schedule");

        expect(response.status).toBe(200);
        expect(response.body).toEqual({ scheduledAt: null });
        expect(cancelScheduledUpdate).toHaveBeenCalledOnce();
    });
});
