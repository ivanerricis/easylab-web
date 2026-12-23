import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { contractInvoiceReminderTable } from "../db/schema";
import { insertAssistanceContract, insertContract, insertCustomer, insertProvider } from "../test/db/fixtures";

// Il database è vero; finti solo gli effetti verso l'esterno, come in `rentalBilling.db.test.ts`.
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

import { getLabConfig } from "../config/lab";
import { checkContractInvoiceReminders } from "./contractInvoiceReminder";
import { isEmailConfigured, sendEmail } from "./emailManager";
import { recordNotification } from "./notificationManager";

/** Mezzogiorno UTC del giorno indicato: a Roma è lo stesso giorno. */
const at = (day: string) => new Date(`${day}T12:00:00Z`);

const createAssistance = async (
    values: Parameters<typeof insertAssistanceContract>[0] = {},
    providerEmail?: string
) => {
    const provider = await insertProvider(providerEmail ? { email: providerEmail } : {});
    const customer = await insertCustomer({ firstName: "Mario", lastName: "Rossi" });

    return insertAssistanceContract({
        status: "active",
        startDate: "2027-01-01",
        termMonths: 12,
        providerId: provider.id,
        customerId: customer.id,
        ...values,
    });
};

const sentEmails = () => vi.mocked(sendEmail).mock.calls.map(([input]) => input);

beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(isEmailConfigured).mockResolvedValue(true);
    vi.mocked(sendEmail).mockResolvedValue(undefined as never);
});

describe("checkContractInvoiceReminders", () => {
    it("prima del quindicesimo giorno non manda nulla, al quindicesimo una email sola", async () => {
        await createAssistance({}, "fornitore@example.com");

        expect(await checkContractInvoiceReminders(at("2027-01-15"))).toBe(0);
        expect(await checkContractInvoiceReminders(at("2027-01-16"))).toBe(1);

        expect(sentEmails()).toHaveLength(1);
        const [email] = sentEmails();
        expect(email.to).toBe("fornitore@example.com");
        expect(email.subject).toBe("Fattura contratto di assistenza - Mario Rossi");
        expect(email.text).toContain("Pronti Via 20");
        expect(email.text).toContain("è iniziato il 1 gennaio 2027");
        expect(email.text).toContain("dal 1 gennaio 2027 al 31 dicembre 2027");

        // Il controllo gira ogni ora: lo stesso giorno e quelli dopo non rimandano.
        expect(await checkContractInvoiceReminders(at("2027-01-16"))).toBe(0);
        expect(await checkContractInvoiceReminders(at("2027-02-20"))).toBe(0);
        expect(sentEmails()).toHaveLength(1);

        const rows = await db.select().from(contractInvoiceReminderTable);
        expect(rows.map((row) => row.periodStart)).toEqual(["2027-01-01"]);
    });

    it("un contratto iniziato tre anni fa riceve un solo promemoria, per l'anno in corso", async () => {
        const contract = await createAssistance({ startDate: "2024-01-01", termMonths: 120 });

        expect(await checkContractInvoiceReminders(at("2027-03-01"))).toBe(1);

        const [email] = sentEmails();
        expect(email.text).toContain("si è rinnovato il 1 gennaio 2027");
        expect(email.text).toContain("dal 1 gennaio 2027 al 31 dicembre 2027");
        expect(await checkContractInvoiceReminders(at("2027-03-02"))).toBe(0);

        const rows = await db.select().from(contractInvoiceReminderTable);
        expect(rows).toHaveLength(1);
        expect(rows[0].contractId).toBe(contract.id);

        // L'anno dopo, al quindicesimo giorno, ne parte uno nuovo.
        expect(await checkContractInvoiceReminders(at("2028-01-15"))).toBe(0);
        expect(await checkContractInvoiceReminders(at("2028-01-16"))).toBe(1);
    });

    it("ignora bozze, annullati, scaduti e noleggi", async () => {
        await createAssistance({ status: "draft" });
        await createAssistance({ status: "cancelled" });
        // Scaduto: inizio nel 2026, durata 12 mesi, finito il 2027-01-01.
        await createAssistance({ startDate: "2026-01-01" });
        const provider = await insertProvider();
        const customer = await insertCustomer({});
        await insertContract({
            type: "rental",
            status: "active",
            startDate: "2027-01-01",
            termMonths: 12,
            billingMonths: 3,
            providerId: provider.id,
            customerId: customer.id,
        });

        expect(await checkContractInvoiceReminders(at("2027-02-01"))).toBe(0);
        expect(sentEmails()).toHaveLength(0);
    });

    it("non avvisa se l'anniversario cade alla data di fine o dopo", async () => {
        // 6 mesi, inizio 2027-01-01: fine 2027-07-01. Dopo il primo anno nulla.
        await createAssistance({ termMonths: 6 });

        expect(await checkContractInvoiceReminders(at("2027-01-16"))).toBe(1);
        expect(sentEmails()[0].text).toContain("dal 1 gennaio 2027 al 30 giugno 2027");
        // Contratto ancora attivo e anniversario (2028-01-01) dopo la fine: scaduto e senza promemoria.
        expect(await checkContractInvoiceReminders(at("2028-02-01"))).toBe(0);
    });

    it("senza email configurata lascia il promemoria in app", async () => {
        vi.mocked(isEmailConfigured).mockResolvedValue(false);
        const contract = await createAssistance();

        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(1);

        expect(sendEmail).not.toHaveBeenCalled();
        expect(recordNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                dedupeKey: `contract-invoice-${contract.id}-2027-01-01`,
                link: `/contracts/${contract.id}`,
                message: expect.stringContaining("non inviata: invio email non configurato"),
            })
        );
    });

    it("se l'invio fallisce lascia il promemoria in app e non riprova", async () => {
        vi.mocked(sendEmail).mockRejectedValue(new Error("SMTP spento"));
        await createAssistance();

        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(1);
        expect(recordNotification).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringContaining("non inviata: invio non riuscito") })
        );

        // La notifica in app chiude il promemoria: nemmeno passati i 15 minuti si riprova.
        await db.update(contractInvoiceReminderTable).set({ createdAt: sql`now() - interval '16 minutes'` });
        expect(await checkContractInvoiceReminders(at("2027-01-21"))).toBe(0);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });
});

describe("promemoria non conclusi", () => {
    /** Una presa in carico rimasta a metà: riga senza `sent_at`, vecchia di `minutes` minuti. */
    const insertClaim = (contractId: number, minutes: number) =>
        db.insert(contractInvoiceReminderTable).values({
            contractId,
            periodStart: "2027-01-01",
            createdAt: sql`now() - make_interval(mins => ${minutes})`,
        });

    const age = () => db.update(contractInvoiceReminderTable).set({ createdAt: sql`now() - interval '16 minutes'` });

    const sentAt = async () => (await db.select().from(contractInvoiceReminderTable)).map((row) => row.sentAt);

    it("dopo un riavvio a metà rimanda una volta sola e chiude il promemoria", async () => {
        const contract = await createAssistance();
        await insertClaim(contract.id, 16);

        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(1);
        expect(await sentAt()).toEqual([expect.any(Date)]);

        await age();
        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(0);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("non rimanda un promemoria preso in carico da poco", async () => {
        const contract = await createAssistance();
        await insertClaim(contract.id, 5);

        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(0);
        expect(sendEmail).not.toHaveBeenCalled();
        expect(await sentAt()).toEqual([null]);
    });

    it("con due controlli in parallelo parte una email sola", async () => {
        await createAssistance();

        const counts = await Promise.all([
            checkContractInvoiceReminders(at("2027-01-20")),
            checkContractInvoiceReminders(at("2027-01-20")),
        ]);

        expect(counts[0] + counts[1]).toBe(1);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("dopo un errore imprevisto resta aperto e si ritenta passati 15 minuti", async () => {
        vi.mocked(getLabConfig).mockRejectedValueOnce(new Error("boom"));
        await createAssistance();

        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(0);
        expect(await sentAt()).toEqual([null]);
        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(0);
        expect(sendEmail).not.toHaveBeenCalled();

        await age();
        expect(await checkContractInvoiceReminders(at("2027-01-20"))).toBe(1);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });
});
