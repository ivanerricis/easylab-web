import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { assistanceHoursAlertTable, assistanceTable, interventionTable, providerTable } from "../db/schema";
import {
    insertAssistanceContract,
    insertCollaborator,
    insertCustomer,
    insertCustomerDevice,
    insertIntervention,
    insertProvider,
    linkContractDevice,
} from "../test/db/fixtures";
import type { NewIntervention } from "../db/types";

// Il database è vero; solo i due effetti verso l'esterno sono finti: l'invio dell'email e la
// notifica in app. Sono quelli che la regola "una sola volta" deve proteggere.
vi.mock("./emailManager", () => ({
    isEmailConfigured: vi.fn(),
    sendEmail: vi.fn(),
}));

vi.mock("./notificationManager", () => ({
    recordNotification: vi.fn(async () => true),
}));

vi.mock("../config/lab", () => ({
    getLabConfig: vi.fn(async () => ({
        labName: "EasyLab",
        labEmail: "info@easylab.it",
        labAddress: "Via Roma 1",
        labPhone: "02 1234567",
        timeZone: "Europe/Rome",
    })),
    getAppTimeZone: vi.fn(async () => "Europe/Rome"),
}));

import { isEmailConfigured, sendEmail } from "./emailManager";
import { recordNotification } from "./notificationManager";
import {
    checkAssistanceThresholds,
    consumingInterventionTypes,
    getContractHoursSummary,
    getMonthlyHours,
    recheckAssistanceHours,
    resetAssistanceAlerts,
} from "./assistanceHours";
import { getPackageInfo, packageSnapshot, resolvePackage, type CatalogPackage } from "./assistancePackages";

type Contract = Awaited<ReturnType<typeof insertAssistanceContract>>;

/** Il pacchetto con ore e prezzo del listino, come li copia la rotta. */
const pack = (key: CatalogPackage) => ({ package: key, ...packageSnapshot(key) });

/**
 * Un intervento collegato al contratto: completato e da remoto, di `hours` ore intere (fino a 23,
 * dalla mezzanotte), salvo diversa richiesta.
 */
const addIntervention = async (contract: Contract, values: Partial<NewIntervention> & { hours?: number } = {}) => {
    const { hours = 1, ...rest } = values;
    const endHour = String(hours).padStart(2, "0");

    return insertIntervention({
        customerId: contract.customerId,
        collaboratorId: (await insertCollaborator()).id,
        contractId: contract.id,
        type: "remote",
        status: "completed",
        interventionDate: "2026-10-10",
        startTime: "00:00",
        endTime: `${endHour}:00`,
        ...rest,
    });
};

/** Un contratto di assistenza con un fornitore dall'indirizzo noto. */
const createContract = async (
    assistance: Parameters<typeof insertAssistanceContract>[1] = {},
    values: Parameters<typeof insertAssistanceContract>[0] = {}
) => {
    const provider = await insertProvider();

    return insertAssistanceContract(
        { providerId: provider.id, customerId: (await insertCustomer()).id, ...values },
        assistance
    );
};

const alertRows = (contractId: number) =>
    db.select().from(assistanceHoursAlertTable).where(eq(assistanceHoursAlertTable.contractId, contractId));

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isEmailConfigured).mockResolvedValue(true);
    vi.mocked(sendEmail).mockResolvedValue(undefined);
    vi.mocked(recordNotification).mockResolvedValue(true);
});

describe("consumingInterventionTypes", () => {
    it("ogni pacchetto consuma i suoi tipi e la consegna di materiale mai", () => {
        expect(consumingInterventionTypes(getPackageInfo("remote_20"))).toEqual(["remote"]);
        expect(consumingInterventionTypes(getPackageInfo("remote_40"))).toEqual(["remote"]);

        for (const key of ["ready_20", "ready_40", "ready_60", "support_base", "support_plus"] as const) {
            expect(consumingInterventionTypes(getPackageInfo(key))).toEqual(["remote", "customer_site", "lab"]);
        }
    });

    it("il pacchetto personalizzato consuma i tipi scelti dall'utente", () => {
        const custom = resolvePackage({
            package: "custom",
            includedHours: 10,
            priceCents: 30000,
            customPriority: 2,
            customTypology: null,
            customCoveredTypes: ["lab"],
        });

        expect(consumingInterventionTypes(custom)).toEqual(["lab"]);
    });
});

describe("getMonthlyHours", () => {
    it("un elemento per ogni mese con ore, dal più recente, più il mese corrente anche a zero", async () => {
        const contract = await createContract();

        await addIntervention(contract, { interventionDate: "2026-08-05", hours: 2 });
        await addIntervention(contract, { interventionDate: "2026-09-30" });
        await addIntervention(contract, { interventionDate: "2026-09-02" });
        // Non conta: non completato.
        await addIntervention(contract, { interventionDate: "2026-07-01", status: "scheduled" });

        expect(await getMonthlyHours(contract.id, "2026-10")).toEqual([
            { month: "2026-10", usedHours: 0 },
            { month: "2026-09", usedHours: 2 },
            { month: "2026-08", usedHours: 2 },
        ]);
    });

    it("il mese corrente con ore non è duplicato", async () => {
        const contract = await createContract();

        await addIntervention(contract);

        expect(await getMonthlyHours(contract.id, "2026-10")).toEqual([{ month: "2026-10", usedHours: 1 }]);
    });

    it("senza nessun intervento c'è comunque il mese corrente", async () => {
        const contract = await createContract();

        expect(await getMonthlyHours(contract.id, "2026-10")).toEqual([{ month: "2026-10", usedHours: 0 }]);
    });
});

describe("checkAssistanceThresholds", () => {
    it("sotto l'80% non scrive e non avvisa nessuno", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 14 });
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(await alertRows(contract.id)).toHaveLength(0);
        expect(sendEmail).not.toHaveBeenCalled();
    });

    it("all'80% manda l'avviso al fornitore, con i dati del contratto", async () => {
        const contract = await createContract(pack("remote_20"));
        const device = await insertCustomerDevice({ customerId: contract.customerId, name: "Server NAS" });
        await linkContractDevice(contract.id, device.id, contract.customerId);

        await addIntervention(contract, { hours: 16 });
        await checkAssistanceThresholds(contract.id, "2026-10");

        // Dal 2026-12-03 anche Remota e Ready contano sull'anno di contratto: la chiave è l'inizio.
        expect(await alertRows(contract.id)).toMatchObject([{ kind: "warning", month: "2026-01-01" }]);
        expect(sendEmail).toHaveBeenCalledTimes(1);

        const mail = vi.mocked(sendEmail).mock.calls[0][0];

        const [provider] = await db.select().from(providerTable).where(eq(providerTable.id, contract.providerId));

        expect(mail.to).toBe(provider.email);
        expect(mail.subject).toMatch(/^Ore di assistenza quasi esaurite nel contratto - Cliente/);
        expect(mail.text).toContain("Assistenza Remota Pack 20 da 20 ore in 12 mesi");
        expect(mail.text).toContain("Server NAS");
        expect(mail.text).toContain("16 ore su 20");
        expect(mail.text).toContain("EasyLab");
        expect(recordNotification).not.toHaveBeenCalled();
    });

    it("al 100% manda l'avviso di esaurimento", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 20 });
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendEmail).mock.calls[0][0].subject).toContain("esaurite nel contratto");
        expect(vi.mocked(sendEmail).mock.calls[0][0].subject).not.toContain("quasi");
    });

    it("un salto oltre il 100% scrive entrambe le righe ma manda solo l'email di esaurimento", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 22 });
        await checkAssistanceThresholds(contract.id, "2026-10");

        const kinds = (await alertRows(contract.id)).map((row) => row.kind).sort();

        expect(kinds).toEqual(["exhausted", "warning"]);
        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendEmail).mock.calls[0][0].subject).not.toContain("quasi");
    });

    it("prima l'80% e poi il 100%: due email, e una chiamata ripetuta non ne manda altre", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 16 });
        await checkAssistanceThresholds(contract.id, "2026-10");
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(sendEmail).toHaveBeenCalledTimes(1);

        await addIntervention(contract, { hours: 4, interventionDate: "2026-10-20" });
        await checkAssistanceThresholds(contract.id, "2026-10");
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(sendEmail).toHaveBeenCalledTimes(2);
        expect(vi.mocked(sendEmail).mock.calls[0][0].subject).toContain("quasi esaurite");
        expect(vi.mocked(sendEmail).mock.calls[1][0].subject).not.toContain("quasi");
        expect((await alertRows(contract.id)).map((row) => row.kind).sort()).toEqual(["exhausted", "warning"]);
    });

    it("il mese dopo non si riparte: le ore di Remota e Ready valgono per tutto l'anno di contratto", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 16, interventionDate: "2026-10-10" });
        await checkAssistanceThresholds(contract.id, "2026-10");
        // Fino al 2026-12-03 novembre ripartiva da zero e mandava un secondo avviso all'80%.
        await addIntervention(contract, { hours: 1, interventionDate: "2026-11-10" });
        await checkAssistanceThresholds(contract.id, "2026-11");

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect((await alertRows(contract.id)).map((row) => row.month)).toEqual(["2026-01-01"]);
    });

    it("con due controlli in parallelo oltre l'80% l'avviso parte una volta sola", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 16 });
        // Più chiamate insieme: si verificano quando due interventi si completano nello stesso istante.
        await Promise.all([
            checkAssistanceThresholds(contract.id, "2026-10"),
            checkAssistanceThresholds(contract.id, "2026-10"),
            checkAssistanceThresholds(contract.id, "2026-10"),
        ]);

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(await alertRows(contract.id)).toHaveLength(1);
    });

    it("con due controlli in parallelo oltre il 100% parte una sola email di esaurimento", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 21 });
        await Promise.all([
            checkAssistanceThresholds(contract.id, "2026-10"),
            checkAssistanceThresholds(contract.id, "2026-10"),
        ]);

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect(vi.mocked(sendEmail).mock.calls[0][0].subject).not.toContain("quasi");
    });

    it("se le ore scendono sotto la soglia l'avviso si riarma e può scattare di nuovo", async () => {
        const contract = await createContract();
        const intervention = await addIntervention(contract, { hours: 16 });

        await checkAssistanceThresholds(contract.id, "2026-10");
        expect(await alertRows(contract.id)).toHaveLength(1);

        // L'intervento torna "programmato": le ore non contano più.
        await db
            .update(interventionTable)
            .set({ status: "scheduled", settlement: null })
            .where(eq(interventionTable.id, intervention.id));
        await checkAssistanceThresholds(contract.id, "2026-10");
        expect(await alertRows(contract.id)).toHaveLength(0);

        await db
            .update(interventionTable)
            .set({ status: "completed", settlement: "contract" })
            .where(eq(interventionTable.id, intervention.id));
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(await alertRows(contract.id)).toHaveLength(1);
        expect(sendEmail).toHaveBeenCalledTimes(2);
    });

    it("tornando sotto il 100% ma restando sopra l'80% si riarma solo l'esaurimento", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 16 });
        const second = await addIntervention(contract, { hours: 6, interventionDate: "2026-10-12" });
        await checkAssistanceThresholds(contract.id, "2026-10");

        await db.delete(interventionTable).where(eq(interventionTable.id, second.id));
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect((await alertRows(contract.id)).map((row) => row.kind)).toEqual(["warning"]);

        await addIntervention(contract, { hours: 6, interventionDate: "2026-10-13" });
        await checkAssistanceThresholds(contract.id, "2026-10");

        // La prima volta una sola email (salto), la seconda di nuovo "esaurito"; "quasi" mai ripetuto.
        expect(sendEmail).toHaveBeenCalledTimes(2);
        expect(vi.mocked(sendEmail).mock.calls[1][0].subject).not.toContain("quasi");
    });

    it("aumentando il pacchetto l'avviso si riarma", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 16 });
        await checkAssistanceThresholds(contract.id, "2026-10");
        expect(sendEmail).toHaveBeenCalledTimes(1);

        await db.update(assistanceTable).set({ includedHours: 40 }).where(eq(assistanceTable.contractId, contract.id));
        await checkAssistanceThresholds(contract.id, "2026-10");
        expect(await alertRows(contract.id)).toHaveLength(0);

        // Tornando a un pacchetto più piccolo la soglia è di nuovo raggiunta, e l'avviso riparte.
        await db.update(assistanceTable).set({ includedHours: 20 }).where(eq(assistanceTable.contractId, contract.id));
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(sendEmail).toHaveBeenCalledTimes(2);
    });

    it("un Supporto conta tutto il contratto e avvisa una volta sola, con la chiave fissa dell'inizio", async () => {
        const contract = await createContract(pack("support_base"));

        // 66 ore su 80 (82%), in tre mesi diversi: sopra l'80% solo sommando tutto il contratto.
        await addIntervention(contract, { hours: 22, interventionDate: "2026-08-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-09-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-10-10" });
        await checkAssistanceThresholds(contract.id, "2026-10");

        // La chiave è il primo giorno del mese di start_date (la fixture parte il 2026-01-01).
        expect(await alertRows(contract.id)).toMatchObject([{ kind: "warning", month: "2026-01-01" }]);
        expect(sendEmail).toHaveBeenCalledTimes(1);

        const mail = vi.mocked(sendEmail).mock.calls[0][0];

        expect(mail.subject).toMatch(/^Ore di assistenza quasi esaurite nel contratto - Cliente/);
        expect(mail.text).toContain("Supporto Base da 80 ore in 12 mesi");
        expect(mail.text).toContain("Sulle ore del contratto sono state usate 66 ore su 80");
        expect(mail.text).not.toContain("ottobre");
    });

    it("un Supporto ignora il mese dell'intervento: un secondo mese non fa scattare un secondo avviso", async () => {
        const contract = await createContract(pack("support_base"));

        await addIntervention(contract, { hours: 22, interventionDate: "2026-08-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-09-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-10-10" });
        await checkAssistanceThresholds(contract.id, "2026-10");
        // Un altro intervento, di un altro mese, ancora sotto il 100%: stessa soglia, nessuna email nuova.
        await addIntervention(contract, { hours: 1, interventionDate: "2026-11-05" });
        await checkAssistanceThresholds(contract.id, "2026-11");
        await recheckAssistanceHours([
            { contractId: contract.id, month: "2026-10" },
            { contractId: contract.id, month: "2026-12" },
        ]);

        expect(sendEmail).toHaveBeenCalledTimes(1);
        expect((await alertRows(contract.id)).map((row) => row.month)).toEqual(["2026-01-01"]);
    });

    it("un Supporto esaurito avvisa una volta con la chiave fissa, anche in app", async () => {
        vi.mocked(isEmailConfigured).mockResolvedValue(false);
        const contract = await createContract(pack("support_base"));

        await addIntervention(contract, { hours: 22, interventionDate: "2026-08-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-09-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-10-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-11-10" });
        await checkAssistanceThresholds(contract.id, "2026-11");
        await checkAssistanceThresholds(contract.id, "2026-12");

        expect(recordNotification).toHaveBeenCalledTimes(1);
        expect(recordNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                dedupeKey: `contract-hours-${contract.id}-2026-01-exhausted`,
                message: expect.stringContaining("ore del contratto"),
            })
        );
        expect((await alertRows(contract.id)).map((row) => row.kind).sort()).toEqual(["exhausted", "warning"]);
    });

    it("cambiare pacchetto toglie tutti gli avvisi e li ricalcola con le nuove ore", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 22 });
        await checkAssistanceThresholds(contract.id, "2026-10");
        expect((await alertRows(contract.id)).map((row) => row.kind).sort()).toEqual(["exhausted", "warning"]);
        expect(sendEmail).toHaveBeenCalledTimes(1);

        // Pronti Via 60: 22 ore su 60 sono sotto ogni soglia.
        await db.update(assistanceTable).set(pack("ready_60")).where(eq(assistanceTable.contractId, contract.id));
        await resetAssistanceAlerts(contract.id, "2026-10");

        expect(await alertRows(contract.id)).toHaveLength(0);

        // Tornando a 20 ore le soglie sono di nuovo raggiunte e l'avviso riparte.
        await db.update(assistanceTable).set(pack("ready_20")).where(eq(assistanceTable.contractId, contract.id));
        await resetAssistanceAlerts(contract.id, "2026-10");

        expect(await alertRows(contract.id)).toHaveLength(2);
        expect(sendEmail).toHaveBeenCalledTimes(2);
    });

    it("un firewall (ore illimitate) non avvisa mai, per quante ore si usino", async () => {
        const contract = await createContract(pack("firewall"));

        await addIntervention(contract, { hours: 22, interventionDate: "2026-08-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-09-10" });
        await addIntervention(contract, { hours: 22, interventionDate: "2026-10-10" });
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(await alertRows(contract.id)).toEqual([]);
        expect(sendEmail).not.toHaveBeenCalled();
        expect(recordNotification).not.toHaveBeenCalled();
    });

    it("passando a un firewall gli avvisi del pacchetto di prima vengono tolti", async () => {
        const contract = await createContract(pack("ready_20"));

        await addIntervention(contract, { hours: 20 });
        await checkAssistanceThresholds(contract.id, "2026-10");
        expect(await alertRows(contract.id)).toHaveLength(2);

        await db.update(assistanceTable).set(pack("firewall")).where(eq(assistanceTable.contractId, contract.id));
        await resetAssistanceAlerts(contract.id, "2026-10");

        expect(await alertRows(contract.id)).toEqual([]);
    });

    it("un contratto di noleggio o inesistente non fa nulla", async () => {
        await checkAssistanceThresholds(999, "2026-10");

        expect(sendEmail).not.toHaveBeenCalled();
    });

    it("se l'invio dell'email fallisce l'avviso resta in app, con la chiave del contratto, mese e soglia", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.mocked(sendEmail).mockRejectedValue(new Error("SMTP spento"));
        const contract = await createContract();

        await addIntervention(contract, { hours: 16 });
        await checkAssistanceThresholds(contract.id, "2026-10");

        // L'invio non è atteso dal ricalcolo: la notifica arriva quando l'errore dell'SMTP torna.
        await vi.waitFor(() => expect(recordNotification).toHaveBeenCalledTimes(1));
        expect(recordNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                dedupeKey: `contract-hours-${contract.id}-2026-01-warning`,
                severity: "warning",
                link: `/contracts/${contract.id}`,
                title: expect.stringContaining("80%"),
            })
        );
        // La riga dell'avviso c'è comunque: l'email non viene ritentata a ogni modifica.
        expect(await alertRows(contract.id)).toHaveLength(1);
    });

    it("senza email configurata l'avviso va in app e non si prova nemmeno a inviare", async () => {
        vi.mocked(isEmailConfigured).mockResolvedValue(false);
        const contract = await createContract();

        await addIntervention(contract, { hours: 20 });
        await checkAssistanceThresholds(contract.id, "2026-10");

        expect(sendEmail).not.toHaveBeenCalled();
        expect(recordNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                dedupeKey: `contract-hours-${contract.id}-2026-01-exhausted`,
                message: expect.stringContaining("non configurato"),
            })
        );
    });
});

describe("recheckAssistanceHours", () => {
    it("controlla una volta sola ogni coppia contratto-mese e ignora quelle senza contratto", async () => {
        const contract = await createContract();

        await addIntervention(contract, { hours: 16 });
        await recheckAssistanceHours([
            { contractId: contract.id, month: "2026-10" },
            { contractId: contract.id, month: "2026-10" },
            { contractId: null, month: "2026-10" },
            { contractId: contract.id, month: null },
        ]);

        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("non lascia uscire un errore di database: l'intervento è già scritto", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});

        // Un mese non valido fa fallire la query: la funzione deve comunque risolvere.
        await expect(recheckAssistanceHours([{ contractId: 1, month: "non-un-mese" }])).resolves.toBeUndefined();
    });

    it("riarma anche con l'intervento tolto (stesso passaggio che fa la rotta DELETE)", async () => {
        const contract = await createContract();
        const intervention = await addIntervention(contract, { hours: 18 });

        await recheckAssistanceHours([{ contractId: contract.id, month: "2026-10" }]);
        await db.delete(interventionTable).where(eq(interventionTable.id, intervention.id));
        await recheckAssistanceHours([{ contractId: contract.id, month: "2026-10" }]);

        expect(await alertRows(contract.id)).toHaveLength(0);
    });
});

describe("getContractHoursSummary", () => {
    it("un pacchetto personalizzato conta solo i tipi scelti, sulle sue ore", async () => {
        const contract = await createContract({
            package: "custom",
            includedHours: 10,
            priceCents: 30000,
            customPriority: 2,
            customCoveredTypes: ["customer_site"],
        });

        await addIntervention(contract, { interventionDate: "2026-10-05", hours: 3, type: "customer_site" });
        await addIntervention(contract, { interventionDate: "2026-10-06", hours: 5 });

        const { hours } = await getContractHoursSummary(contract.id, resolvePackage(contract.assistance), "2026-10");

        expect(hours).toEqual({
            period: "contract",
            month: null,
            usedHours: 3,
            includedHours: 10,
            remainingHours: 7,
        });
    });

    it("un firewall conta le ore usate sul contratto e non ha ore rimaste: sono illimitate", async () => {
        const contract = await createContract(pack("firewall"));

        await addIntervention(contract, { interventionDate: "2026-09-10", hours: 3 });
        await addIntervention(contract, { interventionDate: "2026-10-10", hours: 4, type: "customer_site" });

        const { hours } = await getContractHoursSummary(contract.id, getPackageInfo("firewall"), "2026-10");

        expect(hours).toEqual({
            period: "contract",
            month: null,
            usedHours: 7,
            includedHours: null,
            remainingHours: null,
        });
    });

    it("un Pronti Via somma tutto il contratto, come il Supporto (dal 2026-12-03)", async () => {
        const contract = await createContract();

        await addIntervention(contract, { interventionDate: "2026-09-10", hours: 3 });
        await addIntervention(contract, { interventionDate: "2026-10-10", hours: 4 });

        const { hours, monthlyHours } = await getContractHoursSummary(
            contract.id,
            getPackageInfo("ready_20"),
            "2026-10"
        );

        expect(hours).toEqual({
            period: "contract",
            month: null,
            usedHours: 7,
            includedHours: 20,
            remainingHours: 13,
        });
        expect(monthlyHours).toEqual([
            { month: "2026-10", usedHours: 4 },
            { month: "2026-09", usedHours: 3 },
        ]);
    });

    it("un Supporto somma tutto il contratto, senza mese, e le ore rimaste possono essere negative", async () => {
        const contract = await createContract(pack("support_base"));

        await addIntervention(contract, { interventionDate: "2026-03-10", hours: 22 });
        await addIntervention(contract, { interventionDate: "2026-06-10", hours: 22 });
        await addIntervention(contract, { interventionDate: "2026-09-10", hours: 22 });
        await addIntervention(contract, { interventionDate: "2026-10-10", hours: 22 });

        const { hours, monthlyHours } = await getContractHoursSummary(
            contract.id,
            getPackageInfo("support_base"),
            "2026-10"
        );

        expect(hours).toEqual({
            period: "contract",
            month: null,
            usedHours: 88,
            includedHours: 80,
            remainingHours: -8,
        });
        expect(monthlyHours.map((entry) => entry.month)).toEqual(["2026-10", "2026-09", "2026-06", "2026-03"]);
    });
});
