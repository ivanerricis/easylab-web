import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../db";
import { getNextRentalBillingDate } from "../db/queries/rentalBilling";
import { rentalBillingAlertTable } from "../db/schema";
import {
    insertAssistanceContract,
    insertContract,
    insertCustomer,
    insertCustomerDevice,
    insertProvider,
    linkContractDevice,
} from "../test/db/fixtures";

// Il database è vero; finti solo gli effetti verso l'esterno, come in `assistanceHours.db.test.ts`.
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
import { isEmailConfigured, sendEmail } from "./emailManager";
import { recordNotification } from "./notificationManager";
import { checkRentalBillings } from "./rentalBilling";

/** Mezzogiorno UTC del giorno indicato: a Roma è lo stesso giorno. */
const at = (day: string) => new Date(`${day}T12:00:00Z`);

const createRental = async (values: Parameters<typeof insertContract>[0] = {}, providerEmail?: string) => {
    const provider = await insertProvider(providerEmail ? { email: providerEmail } : {});
    const customer = await insertCustomer({ firstName: "Mario", lastName: "Rossi" });

    return insertContract({
        type: "rental",
        status: "active",
        startDate: "2027-01-01",
        termMonths: 12,
        billingMonths: 3,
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

describe("checkRentalBillings", () => {
    it("avvisa il fornitore 3 giorni prima della fine del periodo, una volta sola", async () => {
        const contract = await createRental({}, "fornitore@example.com");
        const device = await insertCustomerDevice({ customerId: contract.customerId, name: "Stampante HP" });
        await linkContractDevice(contract.id, device.id, contract.customerId);

        expect(await checkRentalBillings(at("2027-03-28"))).toBe(0);
        expect(await checkRentalBillings(at("2027-03-29"))).toBe(1);

        expect(sentEmails()).toHaveLength(1);
        const [email] = sentEmails();
        expect(email.to).toBe("fornitore@example.com");
        expect(email.subject).toBe("Fattura noleggio in scadenza il 1 aprile 2027 - Mario Rossi");
        expect(email.text).toContain("per Stampante HP");
        expect(email.text).toContain("dal 1 gennaio 2027 al 31 marzo 2027 (fatturazione ogni 3 mesi)");
        expect(email.text).not.toContain("ultima fattura");

        // Il controllo gira ogni ora: lo stesso giorno e quelli dopo non riavvisano.
        expect(await checkRentalBillings(at("2027-03-29"))).toBe(0);
        expect(await checkRentalBillings(at("2027-04-01"))).toBe(0);
        expect(sentEmails()).toHaveLength(1);

        const rows = await db.select().from(rentalBillingAlertTable);
        expect(rows.map((row) => row.dueDate)).toEqual(["2027-04-01"]);
    });

    it("non avvisa le scadenze già passate e segna l'ultima fattura", async () => {
        // Inserito a fine anno con inizio a gennaio: i periodi di aprile, luglio e ottobre sono passati.
        await createRental();

        expect(await checkRentalBillings(at("2027-12-30"))).toBe(1);

        const [email] = sentEmails();
        expect(email.subject).toContain("1 gennaio 2028");
        expect(email.text).toContain("dal 1 ottobre 2027 al 31 dicembre 2027");
        expect(email.text).toContain("È l'ultima fattura: il contratto termina il 1 gennaio 2028.");
    });

    it("conta i periodi dall'inizio, con l'aritmetica dei mesi di fine mese", async () => {
        await createRental({ startDate: "2027-01-31", termMonths: 2, billingMonths: 1 });

        // 31 gennaio + 1 mese = 28 febbraio; + 2 mesi = 31 marzo (non 28 marzo).
        expect(await checkRentalBillings(at("2027-02-25"))).toBe(1);
        expect(await checkRentalBillings(at("2027-03-28"))).toBe(1);

        const [first, second] = sentEmails();
        expect(first.subject).toContain("28 febbraio 2027");
        expect(second.subject).toContain("31 marzo 2027");
        expect(second.text).toContain("dal 28 febbraio 2027 al 30 marzo 2027");
    });

    it("con una durata non multipla del periodo fattura l'ultimo pezzo alla fine del contratto", async () => {
        await createRental({ termMonths: 5, billingMonths: 3 });

        expect(await checkRentalBillings(at("2027-05-30"))).toBe(1);

        const [email] = sentEmails();
        expect(email.subject).toContain("1 giugno 2027");
        expect(email.text).toContain("dal 1 aprile 2027 al 31 maggio 2027");
        expect(email.text).toContain("ultima fattura");
    });

    it("ignora bozze, contratti annullati e contratti di assistenza", async () => {
        await createRental({ status: "draft" });
        await createRental({ status: "cancelled" });
        await insertAssistanceContract({ startDate: "2027-01-01", status: "active" });

        expect(await checkRentalBillings(at("2027-03-30"))).toBe(0);
        expect(sentEmails()).toHaveLength(0);
    });

    it("senza email configurata lascia l'avviso in app", async () => {
        vi.mocked(isEmailConfigured).mockResolvedValue(false);
        const contract = await createRental();

        expect(await checkRentalBillings(at("2027-03-30"))).toBe(1);

        expect(sendEmail).not.toHaveBeenCalled();
        expect(recordNotification).toHaveBeenCalledWith(
            expect.objectContaining({
                dedupeKey: `rental-billing-${contract.id}-2027-04-01`,
                link: `/contracts/${contract.id}`,
                message: expect.stringContaining("non inviata: invio email non configurato"),
            })
        );
    });

    it("se l'invio fallisce lascia l'avviso in app e non riprova", async () => {
        vi.mocked(sendEmail).mockRejectedValue(new Error("SMTP spento"));
        await createRental();

        expect(await checkRentalBillings(at("2027-03-30"))).toBe(1);
        expect(recordNotification).toHaveBeenCalledWith(
            expect.objectContaining({ message: expect.stringContaining("non inviata: invio non riuscito") })
        );

        // La notifica in app chiude l'avviso: nemmeno passati i 15 minuti si riprova.
        await db.update(rentalBillingAlertTable).set({ notifiedAt: sql`now() - interval '16 minutes'` });
        expect(await checkRentalBillings(at("2027-03-31"))).toBe(0);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });
});

describe("avvisi non conclusi", () => {
    /** Una presa in carico rimasta a metà: riga senza `sent_at`, vecchia di `minutes` minuti. */
    const insertClaim = (contractId: number, minutes: number, dueDate = "2027-04-01") =>
        db
            .insert(rentalBillingAlertTable)
            .values({ contractId, dueDate, notifiedAt: sql`now() - make_interval(mins => ${minutes})` });

    const age = () => db.update(rentalBillingAlertTable).set({ notifiedAt: sql`now() - interval '16 minutes'` });

    const sentAt = async () => (await db.select().from(rentalBillingAlertTable)).map((row) => row.sentAt);

    it("dopo un riavvio a metà rimanda una volta sola e chiude l'avviso", async () => {
        const contract = await createRental();
        await insertClaim(contract.id, 16);

        expect(await checkRentalBillings(at("2027-03-30"))).toBe(1);
        expect(await sentAt()).toEqual([expect.any(Date)]);

        await age();
        expect(await checkRentalBillings(at("2027-03-30"))).toBe(0);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("non rimanda un avviso preso in carico da poco", async () => {
        const contract = await createRental();
        await insertClaim(contract.id, 5);

        expect(await checkRentalBillings(at("2027-03-30"))).toBe(0);
        expect(sendEmail).not.toHaveBeenCalled();
        expect(await sentAt()).toEqual([null]);
    });

    it("con due controlli in parallelo parte una email sola", async () => {
        await createRental();

        const counts = await Promise.all([
            checkRentalBillings(at("2027-03-30")),
            checkRentalBillings(at("2027-03-30")),
        ]);

        expect(counts[0] + counts[1]).toBe(1);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("se falliscono sia l'email sia la notifica in app resta da ritentare", async () => {
        await createRental();
        vi.mocked(sendEmail).mockRejectedValueOnce(new Error("SMTP spento"));
        vi.mocked(recordNotification).mockResolvedValueOnce(false);

        const onFailure = vi.fn();
        expect(await checkRentalBillings(at("2027-03-30"), onFailure)).toBe(0);
        expect(onFailure).toHaveBeenCalledTimes(1);
        expect(await sentAt()).toEqual([null]);
    });

    it("dopo un errore imprevisto resta aperto e si ritenta passati 15 minuti", async () => {
        vi.mocked(getLabConfig).mockRejectedValueOnce(new Error("boom"));
        await createRental();

        expect(await checkRentalBillings(at("2027-03-30"))).toBe(0);
        expect(await sentAt()).toEqual([null]);
        expect(await checkRentalBillings(at("2027-03-30"))).toBe(0);
        expect(sendEmail).not.toHaveBeenCalled();

        await age();
        expect(await checkRentalBillings(at("2027-03-30"))).toBe(1);
        expect(sendEmail).toHaveBeenCalledTimes(1);
    });

    it("una scadenza passata si manda solo se era stata presa in carico", async () => {
        const claimed = await createRental({}, "preso@example.com");
        await createRental();
        await insertClaim(claimed.id, 16);

        expect(await checkRentalBillings(at("2027-04-10"))).toBe(1);
        expect(sentEmails().map((email) => email.to)).toEqual(["preso@example.com"]);
    });
});

describe("getNextRentalBillingDate", () => {
    it("è la prima scadenza da oggi in poi, la stessa che avvisa il fornitore", async () => {
        const contract = await createRental();

        expect(await getNextRentalBillingDate(contract.id, "2027-01-01")).toBe("2027-04-01");
        // Oggi stesso conta ancora: l'ultimo giorno del periodo è il giorno della fattura.
        expect(await getNextRentalBillingDate(contract.id, "2027-04-01")).toBe("2027-04-01");
        expect(await getNextRentalBillingDate(contract.id, "2027-04-02")).toBe("2027-07-01");
    });

    it("conta dall'inizio, senza deriva di fine mese, e chiude con la fine del contratto", async () => {
        const contract = await createRental({ startDate: "2027-01-31", termMonths: 5, billingMonths: 2 });

        expect(await getNextRentalBillingDate(contract.id, "2027-03-01")).toBe("2027-03-31");
        // Ultimo periodo più corto: l'ultima fattura è alla fine del contratto.
        expect(await getNextRentalBillingDate(contract.id, "2027-06-01")).toBe("2027-06-30");
    });

    it("è nulla dopo l'ultima scadenza e per bozze, annullati e assistenza", async () => {
        const active = await createRental();
        const draft = await createRental({ status: "draft" });
        const cancelled = await createRental({ status: "cancelled" });
        const assistance = await insertAssistanceContract({ startDate: "2027-01-01", status: "active" });

        expect(await getNextRentalBillingDate(active.id, "2028-01-02")).toBeNull();
        expect(await getNextRentalBillingDate(draft.id, "2027-01-01")).toBeNull();
        expect(await getNextRentalBillingDate(cancelled.id, "2027-01-01")).toBeNull();
        expect(await getNextRentalBillingDate(assistance.id, "2027-01-01")).toBeNull();
    });
});
