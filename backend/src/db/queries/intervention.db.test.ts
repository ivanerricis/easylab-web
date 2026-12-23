import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db } from "../index";
import { cashMovementTable, interventionTable } from "../schema";
import {
    insertCollaborator,
    insertCustomer,
    insertDevice,
    insertIntervention,
    insertIssue,
    insertLabIntervention,
    insertTechnician,
} from "../../test/db/fixtures";
import { createIntervention, getInterventionDetailById, updateInterventionById } from "./intervention";
import { getInterventionStats, listInterventions } from "./intervention";

const timeZone = "Europe/Rome";

type ListParams = Omit<Parameters<typeof listInterventions>[0], "timeZone">;

const list = async (params: ListParams) => {
    const result = await listInterventions({ page: 1, pageSize: 100, timeZone, ...params });

    if (Array.isArray(result)) {
        throw new Error("attesa una lista paginata");
    }

    return result;
};

/** Gli id trovati, in ordine crescente: il confronto che interessa quasi sempre. */
const findIds = async (params: ListParams) => (await list(params)).items.map((item) => item.id).sort((a, b) => a - b);

/** Gli id nell'ordine restituito, per i test di ordinamento. */
const orderedIds = async (params: ListParams) => (await list(params)).items.map((item) => item.id);

const search = (text: string) => findIds({ search: text });

describe("listInterventions: ricerca libera", () => {
    it("trova per la descrizione dell'intervento", async () => {
        const target = await insertIntervention({ description: "Sostituito lo zefiro" });
        await insertIntervention({ description: "Altro lavoro" });

        expect(await search("zefiro")).toEqual([target.id]);
    });

    it.each([
        ["il nome", { firstName: "Zefirino" }, "zefir"],
        ["il cognome", { firstName: "Mario", lastName: "Zefirelli" }, "zefir"],
        ["il telefono", { firstName: "Mario", phoneNumber: "333 999 0001" }, "999 0001"],
        ["il secondo telefono", { firstName: "Mario", phoneNumberSecondary: "333 999 0001" }, "999 0001"],
    ])("trova per %s del cliente", async (_label, values, text) => {
        const customer = await insertCustomer(values);
        const target = await insertIntervention({ customerId: customer.id });
        await insertIntervention();

        expect(await search(text)).toEqual([target.id]);
    });

    it.each([
        ["il nome", { firstName: "Zefiro" }],
        ["il cognome", { firstName: "Luca", lastName: "Zefirotti" }],
    ])("trova per %s del collaboratore", async (_label, values) => {
        const collaborator = await insertCollaborator(values);
        const target = await insertIntervention({ collaboratorId: collaborator.id });
        await insertIntervention();

        expect(await search("zefiro")).toEqual([target.id]);
    });

    /** Campi che la ricerca libera non guarda: hanno i menù o nessun indice (vedi la query). */
    it("cerca anche nel problema e nelle note (0066), ma non nel tipo e nello stato", async () => {
        const target = await insertIntervention({
            problem: "zefiro",
            note: "quarzo",
            type: "material_delivery",
            status: "completed",
        });

        expect(await search("zefiro")).toEqual([target.id]);
        expect(await search("quarzo")).toEqual([target.id]);
        expect(await search("consegna")).toEqual([]);
        expect(await search("completed")).toEqual([]);
    });

    it("non distingue maiuscole e minuscole", async () => {
        const target = await insertIntervention({ description: "Stampante BLOCCATA" });

        expect(await search("stampante bloccata")).toEqual([target.id]);
    });

    it("trova il cliente scritto come «Nome Cognome», in qualsiasi ordine", async () => {
        const customer = await insertCustomer({ firstName: "Zefira", lastName: "Quarzetti" });
        const target = await insertIntervention({ customerId: customer.id });
        const sameName = await insertCustomer({ firstName: "Zefira", lastName: "Rossi" });
        await insertIntervention({ customerId: sameName.id });

        expect(await search("Zefira Quarzetti")).toEqual([target.id]);
        expect(await search("quarzetti  zefira")).toEqual([target.id]);
    });

    it("trova il collaboratore scritto come «Nome Cognome»", async () => {
        const collaborator = await insertCollaborator({ firstName: "Zefiro", lastName: "Quarzini" });
        const target = await insertIntervention({ collaboratorId: collaborator.id });
        await insertIntervention();

        expect(await search("Zefiro Quarzini")).toEqual([target.id]);
    });

    it("ignora gli accenti nei nomi di cliente e collaboratore", async () => {
        const customer = await insertCustomer({ firstName: "Nicolò", lastName: "Zefirà" });
        const byCustomer = await insertIntervention({ customerId: customer.id });
        const collaborator = await insertCollaborator({ firstName: "Quarzò" });
        const byCollaborator = await insertIntervention({ collaboratorId: collaborator.id });

        expect(await search("zefira")).toEqual([byCustomer.id]);
        expect(await search("Nicolo Zefira")).toEqual([byCustomer.id]);
        expect(await search("quarzo")).toEqual([byCollaborator.id]);
    });

    it("un numero trova l'intervento con quel numero, non quelli che lo contengono", async () => {
        const interventions = [];
        for (let index = 0; index < 12; index += 1) {
            interventions.push(await insertIntervention());
        }

        expect(await search("1")).toEqual([interventions[0].id]);
    });

    it("una ricerca senza corrispondenze non trova niente e conta zero", async () => {
        await insertIntervention({ description: "qualcosa" });

        expect(await list({ search: "nessuna-corrispondenza" })).toEqual({ items: [], totalItems: 0 });
    });

    it("il totale con la ricerca conta tutte le corrispondenze, non solo la pagina", async () => {
        const customer = await insertCustomer({ firstName: "Zefiro" });
        for (let index = 0; index < 5; index += 1) {
            await insertIntervention({ customerId: customer.id });
        }
        await insertIntervention();

        const result = await list({ search: "zefiro", page: 2, pageSize: 2 });

        expect(result.totalItems).toBe(5);
        expect(result.items).toHaveLength(2);
    });

    it("un intervento che corrisponde in più campi compare una volta sola", async () => {
        const customer = await insertCustomer({ firstName: "Zefiro" });
        const collaborator = await insertCollaborator({ firstName: "Zefiro" });
        const target = await insertIntervention({
            customerId: customer.id,
            collaboratorId: collaborator.id,
            description: "zefiro",
        });

        expect(await list({ search: "zefiro" })).toMatchObject({ items: [{ id: target.id }], totalItems: 1 });
    });

    it("si combina con gli altri filtri", async () => {
        const customer = await insertCustomer({ firstName: "Zefiro" });
        const done = await insertIntervention({ customerId: customer.id, status: "completed" });
        await insertIntervention({ customerId: customer.id, status: "scheduled" });
        await insertIntervention({ status: "completed" });

        expect(await findIds({ search: "zefiro", status: "completed" })).toEqual([done.id]);
    });
});

describe("listInterventions: filtri", () => {
    it("filtra per stato e per tipo", async () => {
        const scheduledOnSite = await insertIntervention({ status: "scheduled", type: "customer_site" });
        const doneRemote = await insertIntervention({ status: "completed", type: "remote" });
        const doneDelivery = await insertIntervention({ status: "completed", type: "material_delivery" });

        expect(await findIds({ status: "scheduled" })).toEqual([scheduledOnSite.id]);
        expect(await findIds({ status: "completed" })).toEqual([doneRemote.id, doneDelivery.id]);
        expect(await findIds({ type: "material_delivery" })).toEqual([doneDelivery.id]);
        expect(await findIds({ status: "completed", type: "remote" })).toEqual([doneRemote.id]);
        expect(await findIds({ status: "all", type: "all" })).toHaveLength(3);
    });

    it("legge l'intervallo delle date di creazione nel fuso del laboratorio", async () => {
        // 23:30 UTC del 9 marzo = 00:30 del 10 marzo a Roma; 22:30 UTC = 23:30 del 9.
        const afterMidnight = await insertIntervention({ created_at: new Date("2026-03-09T23:30:00Z") });
        const beforeMidnight = await insertIntervention({ created_at: new Date("2026-03-09T22:30:00Z") });

        expect(await findIds({ dateFrom: "2026-03-10", dateTo: "2026-03-10" })).toEqual([afterMidnight.id]);
        expect(await findIds({ dateFrom: "2026-03-09", dateTo: "2026-03-09" })).toEqual([beforeMidnight.id]);
    });

    it("filtra per giorno dell'intervento", async () => {
        const target = await insertIntervention({ interventionDate: "2026-06-10" });
        await insertIntervention({ interventionDate: "2026-06-11" });

        expect(await findIds({ scheduledDate: "2026-06-10" })).toEqual([target.id]);
    });

    /**
     * L'intervallo del calendario. Dalla migration 0037_intervention_date_not_null la data non
     * può più mancare: il caso "senza data, sul giorno di creazione" che questo test copriva
     * prima non può più capitare (vedi CHANGELOG del 2026-09-23).
     */
    it("filtra per intervallo del calendario", async () => {
        const inside = await insertIntervention({ interventionDate: "2026-06-10" });
        const firstDay = await insertIntervention({ interventionDate: "2026-06-01" });
        const lastDay = await insertIntervention({ interventionDate: "2026-06-30" });
        await insertIntervention({ interventionDate: "2026-07-01" });
        // Con data dentro l'intervallo ma creato fuori: conta la data dell'intervento, non
        // quella di creazione.
        const datedCreatedOutside = await insertIntervention({
            interventionDate: "2026-06-15",
            created_at: new Date("2026-01-01T10:00:00Z"),
        });

        expect(await findIds({ scheduledFrom: "2026-06-01", scheduledTo: "2026-06-30" })).toEqual([
            inside.id,
            firstDay.id,
            lastDay.id,
            datedCreatedOutside.id,
        ]);
    });

    it("accetta l'intervallo del calendario aperto da un lato", async () => {
        const early = await insertIntervention({ interventionDate: "2026-06-01" });
        const late = await insertIntervention({ interventionDate: "2026-06-30" });

        expect(await findIds({ scheduledFrom: "2026-06-15" })).toEqual([late.id]);
        expect(await findIds({ scheduledTo: "2026-06-15" })).toEqual([early.id]);
    });

    it("filtra per cliente e per collaboratore", async () => {
        const customer = await insertCustomer();
        const collaborator = await insertCollaborator();
        const ofCustomer = await insertIntervention({ customerId: customer.id });
        const ofCollaborator = await insertIntervention({ collaboratorId: collaborator.id });
        await insertIntervention();

        expect(await findIds({ customerId: customer.id })).toEqual([ofCustomer.id]);
        expect(await findIds({ collaboratorId: collaborator.id })).toEqual([ofCollaborator.id]);
        expect((await list({ collaboratorId: collaborator.id })).totalItems).toBe(1);
    });
});

describe("listInterventions: ordinamento e paginazione", () => {
    it("ordina per data di creazione, dal più recente se non si chiede altro", async () => {
        const middle = await insertIntervention({ created_at: new Date("2026-02-01T10:00:00Z") });
        const oldest = await insertIntervention({ created_at: new Date("2026-01-01T10:00:00Z") });
        const newest = await insertIntervention({ created_at: new Date("2026-03-01T10:00:00Z") });

        expect(await orderedIds({})).toEqual([newest.id, middle.id, oldest.id]);
        expect(await orderedIds({ sortOrder: "asc" })).toEqual([oldest.id, middle.id, newest.id]);
    });

    it("ordina per data dell'intervento", async () => {
        const june = await insertIntervention({ interventionDate: "2026-06-01" });
        const may = await insertIntervention({ interventionDate: "2026-05-01" });
        const july = await insertIntervention({ interventionDate: "2026-07-01" });

        expect(await orderedIds({ sortBy: "interventionDate", sortOrder: "asc" })).toEqual([may.id, june.id, july.id]);
    });

    it("ordina per cliente e per stato", async () => {
        const bruno = await insertIntervention({
            customerId: (await insertCustomer({ firstName: "Bruno" })).id,
            status: "completed",
        });
        const anna = await insertIntervention({
            customerId: (await insertCustomer({ firstName: "Anna" })).id,
            status: "scheduled",
        });
        const carla = await insertIntervention({
            customerId: (await insertCustomer({ firstName: "Carla" })).id,
            status: "completed",
        });

        expect(await orderedIds({ sortBy: "customer", sortOrder: "asc" })).toEqual([anna.id, bruno.id, carla.id]);
        // Alfabetico sul valore salvato: completed prima di scheduled.
        const byStatus = await orderedIds({ sortBy: "status", sortOrder: "asc" });

        expect(byStatus.slice(0, 2).sort((a, b) => a - b)).toEqual([bruno.id, carla.id]);
        expect(byStatus[2]).toBe(anna.id);
    });

    it("pagina i risultati e conta tutte le righe", async () => {
        const interventions = [];
        for (let day = 1; day <= 5; day += 1) {
            interventions.push(await insertIntervention({ created_at: new Date(`2026-04-0${day}T10:00:00Z`) }));
        }

        // Dal più recente: 5 4 | 3 2 | 1
        expect(await list({ page: 2, pageSize: 2 })).toMatchObject({
            totalItems: 5,
            items: [{ id: interventions[2].id }, { id: interventions[1].id }],
        });
        expect(await list({ page: 4, pageSize: 2 })).toEqual({ items: [], totalItems: 5 });
    });

    it("senza paginazione restituisce l'elenco intero", async () => {
        await insertIntervention();
        await insertIntervention();

        const result = await listInterventions({ timeZone });

        expect(Array.isArray(result)).toBe(true);
        expect(result).toHaveLength(2);
    });
});

describe("listInterventions: righe e join", () => {
    it("compone i campi mostrati dalle tabelle collegate", async () => {
        const customer = await insertCustomer({
            firstName: "Anna",
            lastName: "Rossi",
            phoneNumber: "011 222",
            phoneNumberSecondary: "02 555",
        });
        const collaborator = await insertCollaborator({ firstName: "Luca", lastName: "Verdi" });
        const target = await insertIntervention({
            customerId: customer.id,
            collaboratorId: collaborator.id,
            type: "remote",
            status: "completed",
            description: "Configurata la stampante",
            price: 40,
            settlement: "paid",
            paymentMethod: "card",
            interventionDate: "2026-06-10",
            startTime: "09:00",
            endTime: "10:30",
        });

        expect(await list({})).toMatchObject({
            totalItems: 1,
            items: [
                {
                    id: target.id,
                    type: "remote",
                    status: "completed",
                    problem: null,
                    description: "Configurata la stampante",
                    note: null,
                    price: 40,
                    paymentMethod: "card",
                    settlement: "paid",
                    invoiceNumber: null,
                    invoiceDate: null,
                    interventionDate: "2026-06-10",
                    startTime: "09:00:00",
                    endTime: "10:30:00",
                    customerId: customer.id,
                    collaboratorId: collaborator.id,
                    contractId: null,
                    customer: "Anna Rossi",
                    customerPhone: "011 222",
                    collaborator: "Luca Verdi",
                    createdAt: target.created_at,
                    updatedAt: null,
                },
            ],
        });
    });

    it("senza paginazione legge anche problema e note, per l'esportazione CSV e la stampa riassuntiva", async () => {
        const target = await insertIntervention({
            problem: "Non si accende",
            note: "Cliente da richiamare",
        });

        const result = await listInterventions({ timeZone });

        if (!Array.isArray(result)) {
            throw new Error("attesa una lista non paginata");
        }

        expect(result[0]).toMatchObject({
            id: target.id,
            problem: "Non si accende",
            note: "Cliente da richiamare",
        });
    });
});

describe("getInterventionStats", () => {
    it("conta gli interventi per stato, zero per gli stati senza righe", async () => {
        await insertIntervention({ status: "scheduled" });
        await insertIntervention({ status: "scheduled" });
        await insertIntervention({ status: "completed" });

        expect(await getInterventionStats(undefined, timeZone)).toMatchObject({
            scheduledCount: 2,
            completedCount: 1,
            toInvoiceCount: 0,
            lab: { openCount: 0, toInvoiceCount: 0, closedCount: 0 },
        });
    });

    /**
     * Il caso di produzione (dicembre 2026): 103 interventi da fatturare, nessuno pagato, e la card
     * li contava zero perché chiedeva anche "pagato". Chi si fattura paga dopo, o paga con carta e
     * vuole comunque la fattura (0054).
     */
    it("toInvoiceCount conta i da fatturare, pagati o no", async () => {
        await insertIntervention({ settlement: "to_invoice" });
        await insertIntervention({ settlement: "to_invoice", paymentMethod: "card", price: 50 });
        // Fatturato: non va più emessa la fattura.
        await insertIntervention({ settlement: "invoiced", invoiceNumber: "1", invoiceDate: "2026-12-01" });
        // Ancora aperto.
        await insertIntervention();
        // Pagato sul posto, senza fattura.
        await insertIntervention({ settlement: "paid", paymentMethod: "card" });

        expect((await getInterventionStats(undefined, timeZone)).toInvoiceCount).toBe(2);
    });
});

describe("listInterventions: filtro billing=to_invoice", () => {
    it("restituisce i da fatturare, le stesse righe della card", async () => {
        const target = await insertIntervention({ settlement: "to_invoice" });
        await insertIntervention({ settlement: "invoiced", invoiceNumber: "7", invoiceDate: "2026-12-01" });
        await insertIntervention();
        await insertIntervention({ settlement: "paid" });

        expect(await findIds({ billing: "to_invoice" })).toEqual([target.id]);
        expect(await findIds({})).toHaveLength(4);
    });

    it("restituisce anche chiusura e fattura di ogni riga", async () => {
        const invoiced = await insertIntervention({
            settlement: "invoiced",
            invoiceNumber: "12",
            invoiceDate: "2026-12-03",
        });

        expect((await list({})).items).toMatchObject([
            { id: invoiced.id, settlement: "invoiced", invoiceNumber: "12", invoiceDate: "2026-12-03" },
        ]);
    });
});

describe("listInterventions: filtro per stato (0054)", () => {
    it("filtra gli aperti, una chiusura, o tutti i chiusi per i vecchi link", async () => {
        const open = await insertIntervention();
        const paid = await insertIntervention({ settlement: "paid" });
        const notDue = await insertIntervention({ settlement: "not_due" });

        expect(await findIds({ status: "open" })).toEqual([open.id]);
        expect(await findIds({ status: "scheduled" })).toEqual([open.id]);
        expect(await findIds({ status: "paid" })).toEqual([paid.id]);
        expect((await findIds({ status: "completed" })).sort()).toEqual([paid.id, notDue.id].sort());
    });
});

describe("vincoli CHECK su tipo e stato", () => {
    it("rifiuta lo stato in lavorazione, tolto dalla migrazione 0050", async () => {
        await expect(insertIntervention({ status: "in_progress" as never, settlement: "paid" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_status_check" },
        });
    });

    it("tiene legati chiusura e stato (0054)", async () => {
        await expect(insertIntervention({ status: "completed", settlement: null })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_settlement_status_check" },
        });
        await expect(insertIntervention({ status: "scheduled", settlement: "not_due" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_settlement_status_check" },
        });
        await expect(insertIntervention({ settlement: "unpaid" as never })).rejects.toMatchObject({
            cause: { code: "23514" },
        });
    });

    it("tiene legati chiusura e metodo di pagamento (0054)", async () => {
        await expect(insertIntervention({ settlement: "paid", paymentMethod: "non_paid" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_settlement_payment_check" },
        });
        await expect(insertIntervention({ paymentMethod: "card" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_settlement_payment_check" },
        });
        await expect(insertIntervention({ settlement: "not_due", paymentMethod: "cash" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_settlement_payment_check" },
        });
        await expect(
            insertIntervention({ settlement: "paid", paymentMethod: "cheque" as never })
        ).rejects.toMatchObject({
            cause: { code: "23514" },
        });
        // Pagato con carta e da fatturare insieme: dalla 0054 si può.
        expect(await insertIntervention({ settlement: "to_invoice", paymentMethod: "card" })).toMatchObject({
            settlement: "to_invoice",
            paymentMethod: "card",
        });
    });

    it("chiude come contratto esattamente gli interventi con contratto (0054)", async () => {
        await expect(insertIntervention({ settlement: "contract" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_settlement_contract_check" },
        });
    });

    it("vuole numero e data fattura esattamente sui fatturati (0054)", async () => {
        await expect(insertIntervention({ settlement: "invoiced" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_invoice_fields_check" },
        });
        await expect(
            insertIntervention({ settlement: "to_invoice", invoiceNumber: "3", invoiceDate: "2026-12-01" })
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "intervention_invoice_fields_check" } });
        await expect(
            insertIntervention({ settlement: "invoiced", invoiceNumber: "3", invoiceDate: null })
        ).rejects.toMatchObject({ cause: { code: "23514", constraint: "intervention_invoice_fields_check" } });
    });

    it("accetta lo stesso numero di fattura su più interventi (0055)", async () => {
        const customer = await insertCustomer();
        await insertIntervention({
            customerId: customer.id,
            settlement: "invoiced",
            invoiceNumber: "5",
            invoiceDate: "2026-11-20",
        });
        expect(
            await insertIntervention({
                customerId: customer.id,
                settlement: "invoiced",
                invoiceNumber: "5",
                invoiceDate: "2026-11-20",
            })
        ).toMatchObject({ invoiceNumber: "5" });
    });

    // I vecchi valori italiani (prima della migrazione 0040) non devono più poter entrare.
    it("rifiuta un tipo nel vecchio valore italiano", async () => {
        await expect(insertIntervention({ type: "intervento_sede" as never })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_type_check" },
        });
    });

    it("rifiuta uno stato nel vecchio valore italiano", async () => {
        await expect(insertIntervention({ status: "completato" as never, settlement: "paid" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_status_check" },
        });
    });
});

/** Un violazione di vincolo: il nome del CHECK o della chiave che l'ha rifiutata. */
const violation = async (action: () => Promise<unknown>) => {
    const error = await action().then(
        () => {
            throw new Error("la scrittura doveva essere rifiutata dal database");
        },
        (caught: unknown) => caught as { constraint?: string; cause?: { constraint?: string } }
    );

    return error.constraint ?? error.cause?.constraint;
};

describe("laboratorio (0066): vincoli di riga", () => {
    const base = async () => ({
        type: "lab" as const,
        interventionDate: "2026-01-01",
        customerId: (await insertCustomer()).id,
        deviceId: (await insertDevice()).id,
        issueId: (await insertIssue()).id,
    });

    it("un laboratorio aperto può non avere il collaboratore, uno chiuso no", async () => {
        await expect(db.insert(interventionTable).values(await base())).resolves.toBeDefined();
        expect(
            await violation(async () =>
                db.insert(interventionTable).values({
                    ...(await base()),
                    status: "completed",
                    settlement: "not_due",
                })
            )
        ).toBe("intervention_collaborator_check");
    });

    it("gli altri tipi hanno sempre il collaboratore", async () => {
        const customer = await insertCustomer();

        expect(
            await violation(() =>
                db
                    .insert(interventionTable)
                    .values({ type: "remote", interventionDate: "2026-01-01", customerId: customer.id })
            )
        ).toBe("intervention_collaborator_check");
    });

    it("dispositivo e difetto ci sono esattamente sul laboratorio", async () => {
        const { deviceId, issueId, ...withoutCatalog } = await base();
        const customer = await insertCustomer();
        const collaborator = await insertCollaborator();

        expect(await violation(() => db.insert(interventionTable).values(withoutCatalog))).toBe(
            "intervention_lab_device_issue_check"
        );
        expect(
            await violation(() => db.insert(interventionTable).values({ ...withoutCatalog, deviceId, issueId: null }))
        ).toBe("intervention_lab_device_issue_check");
        expect(
            await violation(() =>
                db.insert(interventionTable).values({
                    type: "customer_site",
                    interventionDate: "2026-01-01",
                    customerId: customer.id,
                    collaboratorId: collaborator.id,
                    deviceId,
                    issueId,
                })
            )
        ).toBe("intervention_lab_device_issue_check");
    });

    it("password, caselle e tecnico solo sul laboratorio", async () => {
        const customer = await insertCustomer();
        const collaborator = await insertCollaborator();
        const technician = await insertTechnician();
        const row = {
            type: "remote" as const,
            interventionDate: "2026-01-01",
            customerId: customer.id,
            collaboratorId: collaborator.id,
        };

        for (const extra of [
            { password: "x" },
            { dataBackup: true },
            { charger: true },
            { alerted: true },
            { pickedUp: true },
            { technicianId: technician.id },
        ]) {
            expect(await violation(() => db.insert(interventionTable).values({ ...row, ...extra }))).toBe(
                "intervention_lab_only_fields_check"
            );
        }
    });

    it("il laboratorio non ha orari", async () => {
        expect(
            await violation(async () => db.insert(interventionTable).values({ ...(await base()), startTime: "09:00" }))
        ).toBe("intervention_lab_times_check");
    });

    it("il compenso del tecnico c'è solo con il tecnico, e i prezzi non sono negativi", async () => {
        expect(
            await violation(async () => db.insert(interventionTable).values({ ...(await base()), technicianPrice: 10 }))
        ).toBe("intervention_technician_price_check");
        expect(await violation(async () => db.insert(interventionTable).values({ ...(await base()), price: -1 }))).toBe(
            "intervention_prices_check"
        );
    });
});

describe("laboratorio (0066): lista e dettaglio", () => {
    it("la lista porta dispositivo, difetto, tecnico e totale, anche senza collaboratore", async () => {
        const device = await insertDevice("Notebook HP");
        const issue = await insertIssue("Non si accende");
        const technician = await insertTechnician({ firstName: "Paolo", lastName: "Bruni" });
        const lab = await insertLabIntervention({
            deviceId: device.id,
            issueId: issue.id,
            password: "pwd1",
            technicianId: technician.id,
            technicianPrice: 30,
            price: 100,
            alerted: true,
        });

        const [row] = (await list({ type: "lab" })).items;

        expect(row).toMatchObject({
            id: lab.id,
            collaboratorId: null,
            collaborator: null,
            device: "Notebook HP",
            issue: "Non si accende",
            password: "pwd1",
            alerted: true,
            technicianName: "Paolo Bruni",
            technicianPrice: 30,
            price: 100,
            totalPrice: 130,
        });
        const [detail] = await getInterventionDetailById(lab.id);
        expect(detail).toMatchObject({ device: "Notebook HP", issue: "Non si accende", collaboratorName: null });
    });

    it("totalPrice è null senza prezzo né compenso", async () => {
        await insertLabIntervention();

        expect((await list({ type: "lab" })).items[0].totalPrice).toBeNull();
    });

    it("filtra per tecnico esterno", async () => {
        const technician = await insertTechnician();
        const mine = await insertLabIntervention({ technicianId: technician.id });
        await insertLabIntervention();

        expect(await findIds({ technicianId: technician.id })).toEqual([mine.id]);
    });

    it("la ricerca trova dispositivo, difetto, problema, note e password", async () => {
        const device = await insertDevice("Zenbook Quarzo");
        const issue = await insertIssue("Tastiera sporcata");
        const byDevice = await insertLabIntervention({ deviceId: device.id });
        const byIssue = await insertLabIntervention({ issueId: issue.id });
        const byProblem = await insertLabIntervention({ problem: "Ventola rumorosa gialla" });
        const byNote = await insertLabIntervention({ note: "Cliente porta scatola verdastra" });
        const byPassword = await insertLabIntervention({ password: "segreto-ametista" });

        expect(await search("quarzo")).toEqual([byDevice.id]);
        expect(await search("sporcata")).toEqual([byIssue.id]);
        expect(await search("gialla")).toEqual([byProblem.id]);
        expect(await search("verdastra")).toEqual([byNote.id]);
        expect(await search("ametista")).toEqual([byPassword.id]);
    });
});

describe("laboratorio (0066): cassa col tecnico", () => {
    it("l'importo in cassa è prezzo più compenso del tecnico, e segue le modifiche", async () => {
        const collaborator = await insertCollaborator();
        const technician = await insertTechnician();
        const base = await insertLabIntervention();

        const [created] = await createIntervention(
            {
                type: "lab",
                interventionDate: "2026-01-01",
                customerId: base.customerId,
                deviceId: base.deviceId,
                issueId: base.issueId,
                collaboratorId: collaborator.id,
                status: "completed",
                settlement: "paid",
                paymentMethod: "cash",
                price: 50,
                technicianId: technician.id,
                technicianPrice: 20,
            },
            null
        );
        const cash = () => db.select().from(cashMovementTable).where(eq(cashMovementTable.interventionId, created.id));

        expect((await cash())[0].amountCents).toBe(7000);

        await updateInterventionById(created.id, { technicianPrice: 35 }, null);
        expect((await cash())[0].amountCents).toBe(8500);
    });
});

describe("getInterventionStats: incasso e laboratorio (0066)", () => {
    const now = new Date("2026-11-20T10:00:00Z");

    it("conta i laboratori per stato e somma l'incasso del mese su tutti gli interventi, al netto dei tecnici", async () => {
        const technician = await insertTechnician();
        const collaborator = await insertCollaborator();
        // Novembre: un in sede pagato (100), un laboratorio da fatturare (200 + 50 del tecnico).
        await insertIntervention({
            interventionDate: "2026-11-05",
            settlement: "paid",
            paymentMethod: "cash",
            price: 100,
        });
        await insertLabIntervention({
            interventionDate: "2026-11-10",
            collaboratorId: collaborator.id,
            settlement: "to_invoice",
            price: 200,
            technicianId: technician.id,
            technicianPrice: 50,
        });
        // Non contano: non dovuto, contratto/aperto, un altro mese.
        await insertIntervention({ interventionDate: "2026-11-06", settlement: "not_due" });
        await insertLabIntervention({ interventionDate: "2026-11-07", price: 999 });
        await insertIntervention({
            interventionDate: "2026-10-05",
            settlement: "paid",
            paymentMethod: "cash",
            price: 70,
        });
        await insertLabIntervention({
            interventionDate: "2026-10-06",
            collaboratorId: collaborator.id,
            settlement: "paid",
            paymentMethod: "card",
            price: 30,
        });

        const stats = await getInterventionStats(undefined, timeZone, now);

        expect(stats.lab).toEqual({ openCount: 1, toInvoiceCount: 1, closedCount: 2 });
        expect(stats.monthlyRevenue).toBe(350);
        expect(stats.monthlyNetRevenue).toBe(300);
        expect(stats.series.at(-1)).toEqual({ monthKey: "2026-11", value: 350, netValue: 300 });
        expect(stats.series.find((point) => point.monthKey === "2026-10")).toEqual({
            monthKey: "2026-10",
            value: 100,
            netValue: 100,
        });
        // Mese in corso: confronto con ottobre fino allo stesso giorno (il 20).
        expect(stats.previousMonthToDate).toEqual({ revenue: 100, days: 20 });
        // Un mese passato si confronta col mese intero prima: niente confronto "fino a oggi".
        expect((await getInterventionStats("2026-10", timeZone, now)).previousMonthToDate).toBeNull();
        expect((await getInterventionStats("2026-10", timeZone, now)).monthlyRevenue).toBe(100);
    });
});

describe("listInterventions: spareggio", () => {
    it.each(["status", "interventionDate", "customer"])(
        "a parità di %s nessuna riga si ripete o manca tra le pagine",
        async (sortBy) => {
            const customer = await insertCustomer();
            const ids: number[] = [];

            for (let index = 0; index < 12; index += 1) {
                ids.push((await insertIntervention({ customerId: customer.id, interventionDate: "2026-12-01" })).id);
            }

            for (const sortOrder of ["asc", "desc"] as const) {
                const pages = [];

                for (const page of [1, 2, 3]) {
                    pages.push(...(await orderedIds({ sortBy, sortOrder, page, pageSize: 4 } as ListParams)));
                }

                expect(pages).toEqual(sortOrder === "asc" ? ids : [...ids].reverse());
            }
        }
    );
});
