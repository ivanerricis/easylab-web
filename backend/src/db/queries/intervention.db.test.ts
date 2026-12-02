import { describe, expect, it } from "vitest";
import { insertCollaborator, insertCustomer, insertIntervention } from "../../test/db/fixtures";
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
    it("non cerca nel problema, nelle note, nel tipo e nello stato", async () => {
        await insertIntervention({
            problem: "zefiro",
            note: "zefiro",
            type: "material_delivery",
            status: "completed",
        });

        expect(await search("zefiro")).toEqual([]);
        expect(await search("consegna")).toEqual([]);
        expect(await search("completed")).toEqual([]);
    });

    it("non distingue maiuscole e minuscole", async () => {
        const target = await insertIntervention({ description: "Stampante BLOCCATA" });

        expect(await search("stampante bloccata")).toEqual([target.id]);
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
            paid: true,
            paymentMethod: "card",
            interventionDate: "2026-06-10",
            startTime: "09:00",
            endTime: "10:30",
        });

        expect(await list({})).toEqual({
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
                    paid: true,
                    paymentMethod: "card",
                    toInvoice: false,
                    invoiced: false,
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

        expect(await getInterventionStats()).toEqual({
            scheduledCount: 2,
            completedCount: 1,
            toInvoiceCount: 0,
        });
    });

    /**
     * Il caso di produzione (dicembre 2026): 103 interventi da fatturare, nessuno pagato, e la card
     * li contava zero perché chiedeva anche "pagato". Chi si fattura paga dopo.
     */
    it("toInvoiceCount conta i completati da fatturare e non ancora fatturati, pagati o no", async () => {
        await insertIntervention({ status: "completed", toInvoice: true });
        await insertIntervention({ status: "completed", toInvoice: true });
        // Fatturato: non va più emessa la fattura.
        await insertIntervention({ status: "completed", toInvoice: true, invoiced: true });
        // Ancora programmato: la tabella lo mostra rosso, la card non lo conta.
        await insertIntervention({ status: "scheduled", toInvoice: true });
        // Pagato sul posto, senza fattura.
        await insertIntervention({ status: "completed", paid: true, paymentMethod: "card" });

        expect((await getInterventionStats()).toInvoiceCount).toBe(2);
    });
});

describe("listInterventions: filtro billing=to_invoice", () => {
    it("restituisce i completati da fatturare e non fatturati, le stesse righe della card", async () => {
        const target = await insertIntervention({ status: "completed", toInvoice: true, invoiced: false });
        await insertIntervention({ status: "completed", toInvoice: true, invoiced: true });
        await insertIntervention({ status: "scheduled", toInvoice: true });
        await insertIntervention({ status: "completed", paid: true });

        expect(await findIds({ billing: "to_invoice" })).toEqual([target.id]);
        expect(await findIds({})).toHaveLength(4);
    });

    it("restituisce anche il campo invoiced di ogni riga", async () => {
        const invoiced = await insertIntervention({ toInvoice: true, invoiced: true });

        expect((await list({})).items).toMatchObject([{ id: invoiced.id, invoiced: true }]);
    });
});

describe("vincoli CHECK su tipo e stato", () => {
    it("rifiuta lo stato in lavorazione, tolto dalla migrazione 0050", async () => {
        await expect(insertIntervention({ status: "in_progress" as never })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_status_check" },
        });
    });

    it("tiene legati pagato e metodo di pagamento (0053)", async () => {
        await expect(insertIntervention({ paid: true, paymentMethod: "non_paid" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_paid_method_check" },
        });
        await expect(insertIntervention({ paid: false, paymentMethod: "card" })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_paid_method_check" },
        });
        await expect(insertIntervention({ paid: true, paymentMethod: "cheque" as never })).rejects.toMatchObject({
            cause: { code: "23514" },
        });
        expect(await insertIntervention({ paid: true, paymentMethod: "card" })).toMatchObject({
            paid: true,
            paymentMethod: "card",
        });
    });

    it("rifiuta un intervento pagato e anche da fatturare (0053)", async () => {
        await expect(insertIntervention({ paid: true, paymentMethod: "cash", toInvoice: true })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_paid_or_invoice_check" },
        });
    });

    it("rifiuta un intervento fatturato ma non da fatturare", async () => {
        await expect(insertIntervention({ toInvoice: false, invoiced: true })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_invoiced_check" },
        });
    });

    it("accetta fatturato solo se da fatturare, e nasce non fatturato", async () => {
        expect((await insertIntervention()).invoiced).toBe(false);
        expect((await insertIntervention({ toInvoice: true, invoiced: true })).invoiced).toBe(true);
    });

    // I vecchi valori italiani (prima della migrazione 0040) non devono più poter entrare.
    it("rifiuta un tipo nel vecchio valore italiano", async () => {
        await expect(insertIntervention({ type: "intervento_sede" as never })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_type_check" },
        });
    });

    it("rifiuta uno stato nel vecchio valore italiano", async () => {
        await expect(insertIntervention({ status: "completato" as never })).rejects.toMatchObject({
            cause: { code: "23514", constraint: "intervention_status_check" },
        });
    });
});
