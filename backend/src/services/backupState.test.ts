import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const fsPromisesMock = vi.hoisted(() => ({
    readFile: vi.fn(),
    writeFile: vi.fn(),
    mkdir: vi.fn(),
}));

// La scrittura atomica ha i suoi test: qui conta solo cosa si scrive e dove.
vi.mock("./atomicFile", () => ({
    writeFileAtomically: (filePath: string, content: unknown) =>
        fsPromisesMock.writeFile(filePath, content, "utf-8") as Promise<void>,
}));

vi.mock("node:fs", () => ({
    default: { promises: fsPromisesMock },
}));

const secretCryptoMock = vi.hoisted(() => ({
    decryptSecret: vi.fn(),
    encryptSecret: vi.fn(),
}));

vi.mock("./secretCrypto", () => secretCryptoMock);

const emailManagerMock = vi.hoisted(() => ({
    isEmailConfigured: vi.fn(),
    isStoredEmailPasswordUsable: vi.fn(),
}));

vi.mock("./emailManager", () => emailManagerMock);

import { BackupManagerError } from "./backupError";
import path from "node:path";
import { backupSettingsFileName } from "./backupFiles";
import {
    defaultState,
    findSecretsToReconfigure,
    invalidateBackupStateCache,
    loadState,
    moveNextRunToNewTimeZone,
    persistState,
    recordRun,
    sanitizeState,
    setNextRunIfNeeded,
    toPublicState,
    type BackupSettingsState,
} from "./backupState";

beforeEach(() => {
    vi.clearAllMocks();
    invalidateBackupStateCache();
    emailManagerMock.isStoredEmailPasswordUsable.mockResolvedValue(true);
    emailManagerMock.isEmailConfigured.mockResolvedValue(false);
});

describe("sanitizeState", () => {
    it("applica i default quando l'input e' vuoto", () => {
        expect(sanitizeState({})).toEqual(defaultState);
    });

    it.each([0, -1, 366, 1.5])("rifiuta frequencyDays fuori dal range 1-365 (%s)", (frequencyDays) => {
        expect(() => sanitizeState({ frequencyDays })).toThrow(BackupManagerError);
    });

    it.each([0, -1, 366])("rifiuta maxBackupsToKeep fuori dal range 1-365 (%s)", (maxBackupsToKeep) => {
        expect(() => sanitizeState({ maxBackupsToKeep })).toThrow(BackupManagerError);
    });

    it.each([0, -1, 65536])("rifiuta smbPort fuori dal range di una porta valida (%s)", (smbPort) => {
        expect(() => sanitizeState({ smbPort })).toThrow(BackupManagerError);
    });

    it.each(["25:00", "9:00", "12:60", "non-un-orario"])("rifiuta un runAt malformato (%s)", (runAt) => {
        expect(() => sanitizeState({ runAt })).toThrow(BackupManagerError);
    });

    it("ignora l'outputDir dell'input: e' sempre quello configurato dall'app", () => {
        const result = sanitizeState({ outputDir: "/percorso/arbitrario" });
        expect(result.outputDir).toBe(defaultState.outputDir);
    });

    it("ripulisce gli spazi dai campi SMB testuali", () => {
        const result = sanitizeState({ smbHost: "  nas.local  ", smbShare: " backup " });
        expect(result.smbHost).toBe("nas.local");
        expect(result.smbShare).toBe("backup");
    });

    it("riporta a 'idle' un lastRunStatus non fra i valori ammessi", () => {
        // Cast deliberato: simula un file di stato corrotto o di una versione precedente.
        const result = sanitizeState({ lastRunStatus: "boh" as unknown as "idle" });
        expect(result.lastRunStatus).toBe("idle");
    });

    it("tiene dello storico solo le voci valide, degli ultimi 31 giorni", () => {
        const valid = { at: "2026-12-01T02:00:00.000Z", status: "success", origin: "auto", nas: null };
        const runHistory = [
            { at: "non una data", status: "success", origin: "auto", nas: null },
            { ...valid, status: "boh" },
            ...Array.from({ length: 70 }, (_, day) => ({
                ...valid,
                at: new Date(Date.UTC(2026, 9, day + 1)).toISOString(),
            })),
        ];

        // Cast deliberato: simula un file di stato scritto a mano o corrotto.
        const result = sanitizeState({ runHistory } as unknown as Partial<BackupSettingsState>);

        // Dal 9 dicembre (70 ottobre) indietro di 31 giorni: dal 9 novembre escluso, quindi 31 voci.
        expect(result.runHistory).toHaveLength(31);
        expect(result.runHistory.at(-1)?.at).toBe(new Date(Date.UTC(2026, 9, 70)).toISOString());
    });

    it("senza storico nel file (versioni precedenti) parte da uno storico vuoto", () => {
        expect(sanitizeState({}).runHistory).toEqual([]);
    });

    it("un file senza i campi della pianificazione a ore resta alla pianificazione a giorni", () => {
        const result = sanitizeState({ frequencyDays: 3, runAt: "01:30" });

        expect(result).toMatchObject({
            scheduleMode: "days",
            frequencyDays: 3,
            runAt: "01:30",
            weekdays: [1, 2, 3, 4, 5, 6],
            intervalHours: 2,
            windowStart: "08:00",
            windowEnd: "20:00",
            alertedFailures: [],
        });
    });

    it("ordina i giorni della settimana e toglie i doppioni", () => {
        expect(sanitizeState({ weekdays: [5, 1, 5, 0] }).weekdays).toEqual([0, 1, 5]);
    });

    it.each([
        [{ weekdays: [] }, "Scegli almeno un giorno della settimana"],
        [{ weekdays: [7] }, "Scegli almeno un giorno della settimana"],
        [{ intervalHours: 0 }, "L'intervallo deve essere tra 1 e 12 ore"],
        [{ intervalHours: 13 }, "L'intervallo deve essere tra 1 e 12 ore"],
        [{ windowStart: "20:00", windowEnd: "08:00" }, "L'orario di fine deve venire dopo quello di inizio"],
        [{ windowStart: "08:00", windowEnd: "08:00" }, "L'orario di fine deve venire dopo quello di inizio"],
        [{ windowStart: "8", windowEnd: "20:00" }, "Formato orario non valido. Usa HH:mm"],
    ])("rifiuta una pianificazione a ore non valida (%o)", (input, message) => {
        expect(() => sanitizeState(input)).toThrow(message);
    });
});

describe("recordRun", () => {
    it("aggiunge in fondo e scarta le esecuzioni più vecchie di 31 giorni", () => {
        const state = sanitizeState({});
        for (let i = 0; i < 61; i++) {
            recordRun(state, {
                at: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
                status: "success",
                origin: "auto",
                nas: null,
            });
        }

        // Ultima il 2 marzo (61 gennaio): restano dal 31 gennaio in poi.
        expect(state.runHistory).toHaveLength(31);
        expect(state.runHistory[0].at).toBe(new Date(Date.UTC(2026, 0, 31)).toISOString());
    });

    it("con i backup a ore tiene comunque 30 giorni di storico", () => {
        const state = sanitizeState({});
        // 30 giorni, 7 backup al giorno.
        for (let i = 0; i < 30 * 7; i++) {
            recordRun(state, {
                at: new Date(Date.UTC(2026, 0, 1, 8 + (i % 7) * 2) + Math.floor(i / 7) * 86_400_000).toISOString(),
                status: "success",
                origin: "auto",
                nas: null,
            });
        }

        expect(state.runHistory).toHaveLength(30 * 7);
    });
});

describe("setNextRunIfNeeded", () => {
    it("azzera nextRunAt quando l'automatico e' disattivato", () => {
        const state = { ...defaultState, autoEnabled: false, nextRunAt: "2026-01-01T00:00:00.000Z" };
        setNextRunIfNeeded(state, new Date());
        expect(state.nextRunAt).toBeNull();
    });

    it("pianifica oggi stesso se l'orario configurato deve ancora arrivare", () => {
        const state = { ...defaultState, autoEnabled: true, runAt: "23:59", frequencyDays: 1 };
        const reference = new Date(2026, 0, 1, 10, 0, 0);

        setNextRunIfNeeded(state, reference);

        const next = new Date(state.nextRunAt as string);
        expect(next.getDate()).toBe(1);
        expect(next.getHours()).toBe(23);
    });

    it("rimanda di frequencyDays se l'orario configurato e' gia' passato oggi", () => {
        const state = { ...defaultState, autoEnabled: true, runAt: "00:01", frequencyDays: 3 };
        const reference = new Date(2026, 0, 1, 10, 0, 0);

        setNextRunIfNeeded(state, reference);

        const next = new Date(state.nextRunAt as string);
        expect(next.getDate()).toBe(4);
    });
});

describe("setNextRunIfNeeded a ore", () => {
    const hourly = {
        ...defaultState,
        autoEnabled: true,
        scheduleMode: "hours" as const,
        weekdays: [1, 2, 3, 4, 5],
        intervalHours: 3,
        windowStart: "08:00",
        windowEnd: "18:00",
    };

    const nextAfter = (reference: Date, overrides: Partial<BackupSettingsState> = {}) => {
        const state = { ...hourly, ...overrides };
        setNextRunIfNeeded(state, reference);
        return state.nextRunAt === null ? null : new Date(state.nextRunAt);
    };

    it("prende il prossimo orario della fascia nello stesso giorno", () => {
        // Mercoledì 7 gennaio 2026, 09:10: dopo le 08:00 viene le 11:00.
        const next = nextAfter(new Date(2026, 0, 7, 9, 10));
        expect(next).toEqual(new Date(2026, 0, 7, 11, 0));
    });

    it("un orario esattamente uguale a adesso passa al successivo", () => {
        const next = nextAfter(new Date(2026, 0, 7, 11, 0));
        expect(next).toEqual(new Date(2026, 0, 7, 14, 0));
    });

    it("non va oltre la fine della fascia e riparte dall'inizio il giorno dopo", () => {
        // 08, 11, 14, 17: le 20 sarebbero fuori fascia.
        const next = nextAfter(new Date(2026, 0, 7, 17, 30));
        expect(next).toEqual(new Date(2026, 0, 8, 8, 0));
    });

    it("include la fine della fascia quando ci cade sopra", () => {
        const next = nextAfter(new Date(2026, 0, 7, 17, 30), { intervalHours: 2, windowEnd: "18:00" });
        expect(next).toEqual(new Date(2026, 0, 7, 18, 0));
    });

    it("salta i giorni non scelti", () => {
        // Venerdì 9 gennaio sera: sabato e domenica sono esclusi, quindi lunedì 12 alle 08:00.
        const next = nextAfter(new Date(2026, 0, 9, 19, 0));
        expect(next).toEqual(new Date(2026, 0, 12, 8, 0));
    });

    it("con un solo giorno scelto ritrova lo stesso giorno la settimana dopo", () => {
        // Mercoledì sera, solo mercoledì: il mercoledì successivo.
        const next = nextAfter(new Date(2026, 0, 7, 19, 0), { weekdays: [3] });
        expect(next).toEqual(new Date(2026, 0, 14, 8, 0));
    });

    it("la frequenza in giorni non conta nella modalità a ore", () => {
        const next = nextAfter(new Date(2026, 0, 7, 9, 10), { frequencyDays: 7 });
        expect(next).toEqual(new Date(2026, 0, 7, 11, 0));
    });
});

describe("moveNextRunToNewTimeZone", () => {
    // Il calcolo usa l'ora locale di `Date`, cioè `TZ`: qui la si imposta e poi si rimette.
    const originalTz = process.env.TZ;

    afterEach(() => {
        if (originalTz === undefined) {
            delete process.env.TZ;
        } else {
            process.env.TZ = originalTz;
        }
    });

    it("tiene il giorno del prossimo backup e lo porta all'orario impostato nel fuso nuovo", () => {
        // Le 02:00 di Roma del 20 settembre.
        const state = { ...defaultState, autoEnabled: true, runAt: "02:00", nextRunAt: "2026-09-20T00:00:00.000Z" };
        process.env.TZ = "Asia/Tokyo";

        moveNextRunToNewTimeZone(state, "Europe/Rome", new Date("2026-09-15T08:00:00Z"));

        // Le 02:00 di Tokyo dello stesso 20 settembre.
        expect(state.nextRunAt).toBe("2026-09-19T17:00:00.000Z");
    });

    it("se nel fuso nuovo quell'orario è già passato, ripiega sul calcolo da adesso", () => {
        const state = {
            ...defaultState,
            autoEnabled: true,
            runAt: "02:00",
            frequencyDays: 1,
            nextRunAt: "2026-09-15T00:00:00.000Z",
        };
        process.env.TZ = "Asia/Tokyo";
        const now = new Date("2026-09-15T08:00:00Z");

        moveNextRunToNewTimeZone(state, "Europe/Rome", now);

        // Domani alle 02:00 di Tokyo.
        expect(state.nextRunAt).toBe("2026-09-15T17:00:00.000Z");
    });

    it("con l'automatico spento non pianifica nulla", () => {
        const state = { ...defaultState, autoEnabled: false, nextRunAt: "2026-09-20T00:00:00.000Z" };

        moveNextRunToNewTimeZone(state, "Europe/Rome", new Date());

        expect(state.nextRunAt).toBeNull();
    });
});

describe("persistState", () => {
    it("crea la cartella e scrive lo stato come JSON con newline finale", async () => {
        fsPromisesMock.mkdir.mockResolvedValueOnce(undefined);
        fsPromisesMock.writeFile.mockResolvedValueOnce(undefined);

        await persistState(defaultState);

        expect(fsPromisesMock.mkdir).toHaveBeenCalledWith(expect.any(String), { recursive: true });
        const [writtenPath, writtenContent, encoding] = fsPromisesMock.writeFile.mock.calls[0];
        expect(writtenPath).toBe(path.join(process.cwd(), "data", backupSettingsFileName));
        expect(writtenContent.endsWith("\n")).toBe(true);
        expect(JSON.parse(writtenContent)).toEqual(defaultState);
        expect(encoding).toBe("utf-8");
    });
});

describe("loadState", () => {
    it("legge e sanifica lo stato salvato su disco", async () => {
        fsPromisesMock.readFile.mockResolvedValueOnce(JSON.stringify({ frequencyDays: 7, runAt: "03:30" }));

        const state = await loadState();

        expect(state.frequencyDays).toBe(7);
        expect(state.runAt).toBe("03:30");
    });

    it("usa la cache dalla seconda chiamata in poi, senza rileggere il file", async () => {
        fsPromisesMock.readFile.mockResolvedValueOnce(JSON.stringify(defaultState));

        await loadState();
        await loadState();

        expect(fsPromisesMock.readFile).toHaveBeenCalledTimes(1);
    });

    it("se il file manca, ripiega sui default e li persiste", async () => {
        fsPromisesMock.readFile.mockRejectedValueOnce(Object.assign(new Error("ENOENT"), { code: "ENOENT" }));
        fsPromisesMock.mkdir.mockResolvedValueOnce(undefined);
        fsPromisesMock.writeFile.mockResolvedValueOnce(undefined);

        const state = await loadState();

        expect(state).toEqual(defaultState);
        expect(fsPromisesMock.writeFile).toHaveBeenCalledTimes(1);
    });

    // Prima qualunque errore di lettura riscriveva il file con i default: una porta fuori regola
    // costava l'intera configurazione, password cifrata del NAS compresa.
    it("se il file c'è ma non è valido, usa i default senza riscriverlo", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        fsPromisesMock.readFile.mockResolvedValueOnce(JSON.stringify({ ...defaultState, smbPort: 70000 }));

        const state = await loadState();

        expect(state).toEqual(defaultState);
        expect(fsPromisesMock.writeFile).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it("invalidateBackupStateCache forza una rilettura da disco", async () => {
        fsPromisesMock.readFile.mockResolvedValue(JSON.stringify(defaultState));

        await loadState();
        invalidateBackupStateCache();
        await loadState();

        expect(fsPromisesMock.readFile).toHaveBeenCalledTimes(2);
    });
});

describe("findSecretsToReconfigure", () => {
    it("torna vuoto quando la password email e' leggibile e non c'e' password NAS", async () => {
        expect(await findSecretsToReconfigure(defaultState)).toEqual([]);
    });

    it("segnala la password email quando non e' piu' leggibile (chiave diversa dopo un ripristino)", async () => {
        emailManagerMock.isStoredEmailPasswordUsable.mockResolvedValueOnce(false);

        expect(await findSecretsToReconfigure(defaultState)).toContain("Password email (SMTP)");
    });

    it("segnala la password NAS quando la decifratura fallisce", async () => {
        secretCryptoMock.decryptSecret.mockRejectedValueOnce(new Error("bad auth tag"));

        const state = { ...defaultState, smbPasswordEncrypted: "iv:tag:data" };

        expect(await findSecretsToReconfigure(state)).toContain("Password NAS (SMB)");
    });

    it("non segnala la password NAS se e' ancora decifrabile", async () => {
        secretCryptoMock.decryptSecret.mockResolvedValueOnce("segreta");

        const state = { ...defaultState, smbPasswordEncrypted: "iv:tag:data" };

        expect(await findSecretsToReconfigure(state)).not.toContain("Password NAS (SMB)");
    });
});

describe("toPublicState", () => {
    it("nasconde la password cifrata e aggiunge i campi derivati", async () => {
        emailManagerMock.isEmailConfigured.mockResolvedValueOnce(true);
        const state = { ...defaultState, smbPasswordEncrypted: "iv:tag:data" };

        const publicState = await toPublicState(state);

        expect(publicState).not.toHaveProperty("smbPasswordEncrypted");
        expect(publicState.smbPasswordSet).toBe(true);
        expect(publicState.emailConfigured).toBe(true);
        expect(publicState.restoreSecretsToReconfigure).toEqual([]);
    });

    it("smbPasswordSet e' false quando non c'e' alcuna password salvata", async () => {
        const publicState = await toPublicState(defaultState);
        expect(publicState.smbPasswordSet).toBe(false);
    });
});
