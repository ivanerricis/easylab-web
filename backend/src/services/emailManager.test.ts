import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `emailManager` legge/scrive `data/email-settings.json` con `fs.promises` e non passa mai
 * dal db: qui si mocka `node:fs` (import default, come nel sorgente) invece del filesystem
 * reale, così i test non toccano `data/` e restano deterministici sul contenuto del file.
 */
const readFile = vi.fn();
const writeFile = vi.fn();
const mkdir = vi.fn();

// La scrittura atomica ha i suoi test: qui conta solo cosa si scrive e dove.
vi.mock("./atomicFile", () => ({
    writeFileAtomically: (filePath: string, content: unknown) => writeFile(filePath, content, "utf-8") as Promise<void>,
}));

vi.mock("node:fs", () => ({
    default: {
        promises: {
            readFile: (...args: unknown[]) => readFile(...args),
            writeFile: (...args: unknown[]) => writeFile(...args),
            mkdir: (...args: unknown[]) => mkdir(...args),
        },
    },
}));

const decryptSecret = vi.fn();
const encryptSecret = vi.fn();

vi.mock("./secretCrypto", () => ({
    decryptSecret: (payload: string) => decryptSecret(payload) as Promise<string>,
    encryptSecret: (value: string) => encryptSecret(value) as Promise<string>,
}));

const insertEmailLog = vi.fn<(data: unknown) => Promise<void>>();
const deleteEmailLogBefore = vi.fn<(threshold: Date) => Promise<void>>();

vi.mock("../db/queries/emailLog", () => ({
    insertEmailLog: (data: unknown) => insertEmailLog(data),
    deleteEmailLogBefore: (threshold: Date) => deleteEmailLogBefore(threshold),
}));

const sendMail = vi.fn();
const createTransport = vi.fn<(config: unknown) => { sendMail: typeof sendMail }>(() => ({ sendMail }));

vi.mock("nodemailer", () => ({
    default: { createTransport: (config: unknown) => createTransport(config) },
}));

import {
    EmailManagerError,
    getEmailSettings,
    invalidateEmailSettingsCache,
    isEmailConfigured,
    isStoredEmailPasswordUsable,
    sendEmail,
    testEmailConnection,
    updateEmailSettings,
    type EmailSettingsInput,
    type EmailSettingsState,
} from "./emailManager";

/** Stato come si trova già cifrato su disco: `updateEmailSettings` non lo tocca se non gli viene passata una nuova password. */
const storedState = (overrides: Partial<EmailSettingsState> = {}): EmailSettingsState => ({
    enabled: true,
    host: "smtp.easylab.it",
    port: 587,
    secure: false,
    username: "lab@easylab.it",
    fromName: "Laboratorio",
    fromEmail: "lab@easylab.it",
    alertEmail: "",
    passwordEncrypted: "iv:tag:data",
    ...overrides,
});

const enableInput = (overrides: Partial<EmailSettingsInput> = {}): EmailSettingsInput => ({
    enabled: true,
    host: "smtp.easylab.it",
    port: 587,
    secure: false,
    username: "lab@easylab.it",
    fromName: "Laboratorio",
    fromEmail: "lab@easylab.it",
    alertEmail: "",
    ...overrides,
});

beforeEach(() => {
    vi.clearAllMocks();
    invalidateEmailSettingsCache();
    // Senza file su disco `loadState` riparte dai default: è lo stato di partenza realistico
    // di un'installazione appena creata.
    readFile.mockRejectedValue(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
    writeFile.mockResolvedValue(undefined);
    mkdir.mockResolvedValue(undefined);
    encryptSecret.mockImplementation(async (value: string) => `cifrato:${value}`);
    decryptSecret.mockImplementation(async (payload: string) => {
        if (!payload.startsWith("cifrato:")) {
            throw new Error("payload non riconosciuto");
        }
        return payload.slice("cifrato:".length);
    });
    sendMail.mockResolvedValue(undefined);
});

describe("invalidateEmailSettingsCache", () => {
    it("forza una nuova lettura dal disco alla chiamata successiva", async () => {
        await isEmailConfigured();
        expect(readFile).toHaveBeenCalledTimes(1);

        // Senza invalidare, lo stato resta in cache: nessuna nuova lettura.
        await isEmailConfigured();
        expect(readFile).toHaveBeenCalledTimes(1);

        invalidateEmailSettingsCache();
        await isEmailConfigured();
        expect(readFile).toHaveBeenCalledTimes(2);
    });
});

describe("lettura del file", () => {
    // Prima una porta fuori regola faceva scartare il file intero e riscriverlo coi default:
    // spariva anche la password cifrata, senza che nessuno se ne accorgesse.
    it("una porta non valida torna al default e il resto della configurazione resta", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ port: 70000 })));

        const settings = await getEmailSettings();

        expect(settings).toMatchObject({ port: 587, host: "smtp.easylab.it", passwordSet: true });
        expect(writeFile).not.toHaveBeenCalled();
    });
});

describe("isEmailConfigured", () => {
    it("è false sull'installazione appena creata (nessun file, stato di default)", async () => {
        expect(await isEmailConfigured()).toBe(false);
    });

    it("è true solo quando abilitato e con tutti i campi richiesti", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState()));

        expect(await isEmailConfigured()).toBe(true);
    });

    it("è false se manca l'host anche con enabled true", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ host: "" })));

        expect(await isEmailConfigured()).toBe(false);
    });
});

describe("isStoredEmailPasswordUsable", () => {
    it("è true quando non c'è nessuna password salvata (nulla da decifrare)", async () => {
        expect(await isStoredEmailPasswordUsable()).toBe(true);
        expect(decryptSecret).not.toHaveBeenCalled();
    });

    it("è true quando la password salvata si decifra correttamente", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:segreta" })));

        expect(await isStoredEmailPasswordUsable()).toBe(true);
        expect(decryptSecret).toHaveBeenCalledWith("cifrato:segreta");
    });

    // Caso reale: dopo un ripristino su una macchina con `data/secret.key` diverso il
    // payload cifrato non si decifra più. Va rilevato come "non usabile", non come eccezione.
    it("è false quando la chiave di decifratura non corrisponde più", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato-con-altra-chiave" })));

        expect(await isStoredEmailPasswordUsable()).toBe(false);
    });
});

describe("getEmailSettings", () => {
    it("non espone mai la password cifrata, solo se è impostata", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState()));

        const settings = await getEmailSettings();

        expect(settings).not.toHaveProperty("passwordEncrypted");
        expect(settings.passwordSet).toBe(true);
        expect(settings.host).toBe("smtp.easylab.it");
    });

    it("passwordSet è false sullo stato di default", async () => {
        const settings = await getEmailSettings();

        expect(settings.passwordSet).toBe(false);
    });
});

describe("updateEmailSettings", () => {
    it("salva i campi con i valori normalizzati (trim) quando l'invio resta disabilitato", async () => {
        // Stato già esistente su disco: evita il salvataggio implicito dei default che
        // `loadState` farebbe altrimenti al primo accesso, che confonderebbe il conteggio.
        readFile.mockResolvedValue(JSON.stringify(storedState({ enabled: false, passwordEncrypted: null })));

        const result = await updateEmailSettings(
            enableInput({ enabled: false, host: "  smtp.test  ", username: " u " })
        );

        expect(result.enabled).toBe(false);
        expect(result.host).toBe("smtp.test");
        expect(result.username).toBe("u");
        expect(writeFile).toHaveBeenCalledTimes(1);
    });

    // La cache era l'oggetto modificato sul posto prima della validazione: un salvataggio
    // rifiutato restava in memoria come se fosse andato a buon fine, senza essere su disco.
    it("un salvataggio rifiutato non cambia le impostazioni in memoria", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ enabled: false, host: "smtp.vecchio" })));

        await expect(updateEmailSettings(enableInput({ host: "", fromEmail: "" }))).rejects.toMatchObject({
            statusCode: 400,
        });

        expect(await getEmailSettings()).toMatchObject({ enabled: false, host: "smtp.vecchio" });
        expect(writeFile).not.toHaveBeenCalled();
    });

    it("rifiuta l'abilitazione senza host, utente o mittente", async () => {
        await expect(updateEmailSettings(enableInput({ host: "" }))).rejects.toMatchObject({ statusCode: 400 });
        await expect(updateEmailSettings(enableInput({ password: "segreta" }))).resolves.toMatchObject({
            enabled: true,
        });
    });

    it("rifiuta un'email mittente malformata", async () => {
        await expect(
            updateEmailSettings(enableInput({ fromEmail: "non-una-email", password: "segreta" }))
        ).rejects.toMatchObject({ statusCode: 400 });
    });

    /**
     * Q4: prima "Salva" (qui) validava il mittente con una regex permissiva, mentre "Invia
     * prova" (routes/settings.ts, emailTestSchema) e routes/customers.ts usavano `.email()` di
     * zod. Un indirizzo come questo passava di qua ed era rifiutato di là. Ora entrambi usano
     * `.email()` di zod, quindi anche qui va rifiutato.
     */
    it("rifiuta un mittente con punti consecutivi, come fa già .email() di zod altrove", async () => {
        await expect(
            updateEmailSettings(enableInput({ fromEmail: "a..b@x.it", password: "segreta" }))
        ).rejects.toMatchObject({ statusCode: 400 });
    });

    it("rifiuta un'email per gli avvisi malformata, anche a invio spento", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ enabled: false })));

        await expect(
            updateEmailSettings(enableInput({ enabled: false, alertEmail: "non-una-email" }))
        ).rejects.toMatchObject({ statusCode: 400, message: "L'email per gli avvisi non è valida" });
        expect(writeFile).not.toHaveBeenCalled();
    });

    it("salva l'email per gli avvisi senza spazi e accetta di lasciarla vuota", async () => {
        await expect(
            updateEmailSettings(enableInput({ alertEmail: "  tecnico@easylab.it ", password: "segreta" }))
        ).resolves.toMatchObject({ alertEmail: "tecnico@easylab.it" });
        await expect(updateEmailSettings(enableInput({ alertEmail: "", password: "segreta" }))).resolves.toMatchObject({
            alertEmail: "",
        });
    });

    it("tiene l'email per gli avvisi salvata se il corpo non la manda", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ alertEmail: "tecnico@easylab.it" })));
        const { alertEmail: _alertEmail, ...input } = enableInput({ password: "segreta" });

        await expect(updateEmailSettings(input)).resolves.toMatchObject({ alertEmail: "tecnico@easylab.it" });
    });

    it("carica un file vecchio, senza l'email per gli avvisi, con il valore vuoto", async () => {
        const { alertEmail: _alertEmail, ...old } = storedState();
        readFile.mockResolvedValue(JSON.stringify(old));

        expect(await getEmailSettings()).toMatchObject({ host: "smtp.easylab.it", alertEmail: "" });
    });

    it("rifiuta l'abilitazione senza nessuna password, né nuova né già salvata", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ enabled: false, passwordEncrypted: null })));

        await expect(updateEmailSettings(enableInput())).rejects.toMatchObject({ statusCode: 400 });
        expect(writeFile).not.toHaveBeenCalled();
    });

    it("cifra la nuova password e la salva", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ enabled: false, passwordEncrypted: null })));

        const result = await updateEmailSettings(enableInput({ password: "segreta" }));

        expect(encryptSecret).toHaveBeenCalledWith("segreta");
        expect(result.passwordSet).toBe(true);
        const [, payload] = writeFile.mock.calls[0] as [string, string];
        expect(payload).toContain("cifrato:segreta");
    });

    it("mantiene la password già salvata quando non ne viene fornita una nuova", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ enabled: false })));

        const result = await updateEmailSettings(enableInput());

        expect(result.enabled).toBe(true);
        expect(result.passwordSet).toBe(true);
        expect(encryptSecret).not.toHaveBeenCalled();
    });

    it("tutti gli errori di validazione sono EmailManagerError", async () => {
        await expect(updateEmailSettings(enableInput())).rejects.toBeInstanceOf(EmailManagerError);
    });
});

describe("testEmailConnection", () => {
    const config = {
        host: "smtp.easylab.it",
        port: 587,
        secure: false,
        username: "lab@easylab.it",
        password: "segreta",
        fromName: "Laboratorio",
        fromEmail: "lab@easylab.it",
    };

    /** Il buco che questo test chiude: senza, un attaccante in mezzo toglieva STARTTLS e leggeva la password. */
    it("senza TLS implicito pretende STARTTLS invece di ripiegare sul testo in chiaro", async () => {
        await testEmailConnection(config);
        expect(createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ secure: false, requireTLS: true }));

        await testEmailConnection({ ...config, port: 465, secure: true });
        expect(createTransport).toHaveBeenLastCalledWith(expect.objectContaining({ secure: true, requireTLS: false }));
    });

    it("apre la connessione con le credenziali passate e invia il messaggio di prova", async () => {
        await testEmailConnection(config);

        expect(createTransport).toHaveBeenCalledWith(
            expect.objectContaining({
                host: config.host,
                port: config.port,
                auth: { user: config.username, pass: config.password },
            })
        );
        expect(sendMail).toHaveBeenCalledWith(
            expect.objectContaining({
                from: { name: "Laboratorio", address: "lab@easylab.it" },
                to: config.fromEmail,
                subject: expect.stringContaining("test"),
            })
        );
    });

    /**
     * D2: senza tetti espliciti nodemailer usa i suoi default (2 minuti per la connessione, 10
     * per il socket). Con un SMTP irraggiungibile, un invio innescato dal login (vedi
     * authManager.ts, notifyIfNewDevice) restava appeso ben oltre i ~100s con cui Cloudflare
     * Tunnel chiude la richiesta con un 524.
     */
    it("passa al transporter tetti di tempo più stretti dei default di nodemailer", async () => {
        await testEmailConnection(config);

        const [passedConfig] = createTransport.mock.calls.at(-1) as [
            { connectionTimeout: number; greetingTimeout: number; socketTimeout: number },
        ];
        expect(passedConfig.connectionTimeout).toBeGreaterThan(0);
        expect(passedConfig.connectionTimeout).toBeLessThanOrEqual(15_000);
        expect(passedConfig.greetingTimeout).toBeGreaterThan(0);
        expect(passedConfig.greetingTimeout).toBeLessThanOrEqual(15_000);
        expect(passedConfig.socketTimeout).toBeGreaterThan(0);
        expect(passedConfig.socketTimeout).toBeLessThanOrEqual(15_000);
    });

    it("usa solo l'indirizzo quando manca il nome mittente", async () => {
        await testEmailConnection({ ...config, fromName: "" });

        expect(sendMail).toHaveBeenCalledWith(
            expect.objectContaining({ from: { name: "", address: config.fromEmail } })
        );
    });

    it("traduce l'errore SMTP in EmailManagerError 502", async () => {
        sendMail.mockRejectedValue(new Error("Connessione rifiutata"));

        await expect(testEmailConnection(config)).rejects.toMatchObject({
            statusCode: 502,
            message: "Connessione rifiutata",
        });
    });

    it("usa un messaggio di fallback quando l'errore non è un Error", async () => {
        sendMail.mockRejectedValue("boom");

        await expect(testEmailConnection(config)).rejects.toMatchObject({
            statusCode: 502,
            message: "Invio email di test non riuscito",
        });
    });

    describe("senza password scritta", () => {
        const { password: _password, ...withoutPassword } = config;

        it("usa la password salvata se host e utente sono quelli salvati", async () => {
            readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:salvata" })));

            await testEmailConnection({ ...withoutPassword, host: " SMTP.easylab.it " });
            await testEmailConnection({ ...withoutPassword, password: "" });

            expect(createTransport).toHaveBeenLastCalledWith(
                expect.objectContaining({ auth: { user: config.username, pass: "salvata" } })
            );
            expect(sendMail).toHaveBeenCalledTimes(2);
        });

        it("la password scritta ha la precedenza su quella salvata", async () => {
            readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:salvata" })));

            await testEmailConnection(config);

            expect(createTransport).toHaveBeenLastCalledWith(
                expect.objectContaining({ auth: { user: config.username, pass: "segreta" } })
            );
        });

        it("risponde 400 se non c'è nessuna password salvata", async () => {
            await expect(testEmailConnection(withoutPassword)).rejects.toMatchObject({
                statusCode: 400,
                message: "Per testare la connessione scrivi la password",
            });
            expect(sendMail).not.toHaveBeenCalled();
        });

        it("non consegna la password salvata a un host o un utente diversi", async () => {
            readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:salvata" })));

            await expect(testEmailConnection({ ...withoutPassword, host: "smtp.altro.it" })).rejects.toMatchObject({
                statusCode: 400,
            });
            await expect(
                testEmailConnection({ ...withoutPassword, username: "altro@easylab.it" })
            ).rejects.toMatchObject({ statusCode: 400 });
            expect(createTransport).not.toHaveBeenCalled();
        });
    });
});

describe("sendEmail", () => {
    const input = { kind: "alert" as const, to: "cliente@example.com", subject: "Oggetto", text: "Corpo" };

    it("rifiuta con 400 quando l'invio non è abilitato", async () => {
        await expect(sendEmail(input)).rejects.toMatchObject({ statusCode: 400 });
        expect(sendMail).not.toHaveBeenCalled();
    });

    it("rifiuta con 400 quando la configurazione è incompleta anche se enabled è true", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ host: "" })));

        await expect(sendEmail(input)).rejects.toMatchObject({ statusCode: 400 });
    });

    it("invia con la password decifrata e il mittente formattato", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:segreta" })));

        await sendEmail(input);

        expect(decryptSecret).toHaveBeenCalledWith("cifrato:segreta");
        expect(createTransport).toHaveBeenCalledWith(
            expect.objectContaining({ auth: { user: "lab@easylab.it", pass: "segreta" } })
        );
        expect(sendMail).toHaveBeenCalledWith(
            expect.objectContaining({
                from: { name: "Laboratorio", address: "lab@easylab.it" },
                to: input.to,
                subject: input.subject,
            })
        );
    });

    it("passa l'indirizzo di risposta a nodemailer", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:segreta" })));

        await sendEmail({ ...input, replyTo: "info@easylab.it" });

        expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({ replyTo: "info@easylab.it" }));
    });

    // Il `cid` è ciò che distingue un logo incorporato nell'HTML da un allegato scaricabile:
    // deve tradursi nella `contentDisposition` giusta per ogni allegato.
    it("distingue allegati inline (con cid) da allegati normali", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:segreta" })));

        await sendEmail({
            ...input,
            attachments: [
                { filename: "logo.png", content: Buffer.from("x"), cid: "logo@easylab" },
                { filename: "intervento.pdf", content: Buffer.from("y") },
            ],
        });

        const sent = sendMail.mock.calls[0][0] as { attachments: { contentDisposition: string }[] };
        expect(sent.attachments[0].contentDisposition).toBe("inline");
        expect(sent.attachments[1].contentDisposition).toBe("attachment");
    });

    it("traduce un fallimento SMTP in EmailManagerError 502", async () => {
        readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:segreta" })));
        sendMail.mockRejectedValue(new Error("Timeout"));

        await expect(sendEmail(input)).rejects.toMatchObject({ statusCode: 502, message: "Timeout" });
    });

    describe("registro delle email", () => {
        beforeEach(() => {
            sendMail.mockResolvedValue(undefined);
            readFile.mockResolvedValue(JSON.stringify(storedState({ passwordEncrypted: "cifrato:segreta" })));
        });

        it("registra un invio riuscito con il testo, e toglie le voci di oltre 90 giorni", async () => {
            await sendEmail({ ...input, link: "/contracts/3" });

            expect(insertEmailLog).toHaveBeenCalledWith({
                kind: "alert",
                recipient: "cliente@example.com",
                subject: "Oggetto",
                body: "Corpo",
                error: null,
                link: "/contracts/3",
            });
            const threshold = deleteEmailLogBefore.mock.calls[0][0].getTime();
            expect(Math.round((Date.now() - threshold) / 86_400_000)).toBe(90);
        });

        it("di un'email a un cliente non conserva il testo", async () => {
            await sendEmail({ ...input, kind: "customer" });

            expect(insertEmailLog).toHaveBeenCalledWith(expect.objectContaining({ kind: "customer", body: null }));
        });

        it("registra l'errore, anche quando è la password salvata a non essere più leggibile", async () => {
            sendMail.mockRejectedValueOnce(new Error("Timeout"));
            await expect(sendEmail(input)).rejects.toMatchObject({ statusCode: 502 });
            expect(insertEmailLog).toHaveBeenLastCalledWith(expect.objectContaining({ error: "Timeout" }));

            decryptSecret.mockRejectedValueOnce(new Error("Unsupported state"));
            await expect(sendEmail(input)).rejects.toMatchObject({ statusCode: 502 });
            expect(insertEmailLog).toHaveBeenLastCalledWith(
                expect.objectContaining({ error: expect.stringContaining("non è più leggibile") as unknown })
            );
        });

        it("se il registro non si scrive, un'email partita resta partita", async () => {
            const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
            insertEmailLog.mockRejectedValueOnce(new Error("database spento"));

            await expect(sendEmail(input)).resolves.toBeUndefined();
            expect(sendMail).toHaveBeenCalledTimes(1);

            consoleError.mockRestore();
        });
    });
});
