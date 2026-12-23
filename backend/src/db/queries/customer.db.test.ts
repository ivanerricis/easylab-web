import { describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { insertCustomer } from "../../test/db/fixtures";
import { db } from "../index";
import { customerTable } from "../schema";
import { createCustomer, listCustomers, updateCustomerById } from "./customer";
import { customerDisplayName, customerName } from "./personName";

/** Gli id trovati, in ordine: il confronto che interessa quasi sempre. */
const findIds = async (params: Omit<Parameters<typeof listCustomers>[0], "page" | "pageSize">) => {
    const result = await listCustomers({ page: 1, pageSize: 100, ...params });

    if (Array.isArray(result)) {
        throw new Error("attesa una lista paginata");
    }

    return result.items.map((item) => item.id).sort((a, b) => a - b);
};

const search = (text: string) => findIds({ search: text });

describe("listCustomers: ricerca libera", () => {
    it.each([
        ["il nome", { firstName: "Zefirino" }],
        ["il cognome", { firstName: "Mario", lastName: "Zefirelli" }],
        ["il telefono", { firstName: "Mario", phoneNumber: "333 999 0001" }],
        ["il secondo telefono", { firstName: "Mario", phoneNumberSecondary: "333 999 0001" }],
        ["l'email", { firstName: "Mario", email: "zefiro@example.com" }],
        ["la città", { firstName: "Mario", city: "Zefiropoli" }],
    ])("trova per %s", async (label, values) => {
        const target = await insertCustomer(values);
        await insertCustomer();

        const text = label.includes("telefono") ? "999 0001" : "zefir";
        expect(await search(text)).toEqual([target.id]);
    });

    it("non distingue maiuscole e minuscole", async () => {
        const target = await insertCustomer({ firstName: "ZEFIRO" });

        expect(await search("zefiro")).toEqual([target.id]);
    });

    describe("non distingue gli accenti (nome, cognome, città)", () => {
        it.each([
            ["il nome", { firstName: "Nicolò" }, "Nicolo"],
            ["il cognome", { firstName: "Mario", lastName: "Perù" }, "Peru"],
            ["la città", { firstName: "Mario", city: "Forlì" }, "Forli"],
        ])("trova per %s scritto senza accento", async (_label, values, searchText) => {
            const target = await insertCustomer(values);
            const decoy = await insertCustomer();

            expect(await search(searchText)).toEqual([target.id]);
            expect(await search(searchText)).not.toContain(decoy.id);
        });

        it("il nome accentato si trova ancora scrivendolo con l'accento", async () => {
            const target = await insertCustomer({ firstName: "Nicolò" });

            expect(await search("Nicolò")).toEqual([target.id]);
        });

        it("togliere l'accento non fa comparire nomi non correlati", async () => {
            const target = await insertCustomer({ firstName: "Nicolò" });
            const unrelated = await insertCustomer({ firstName: "Marco", lastName: "Verdi" });

            expect(await search("Nicolo")).toEqual([target.id]);
            expect(await search("Nicolo")).not.toContain(unrelated.id);
        });
    });

    describe("più parole (nome e cognome insieme)", () => {
        it("trova per nome e cognome, in qualsiasi ordine", async () => {
            const target = await insertCustomer({ firstName: "Anna", lastName: "Romano" });
            await insertCustomer({ firstName: "Anna", lastName: "Bianchi" });
            await insertCustomer({ firstName: "Luca", lastName: "Romano" });

            expect(await search("Anna Romano")).toEqual([target.id]);
            expect(await search("Romano Anna")).toEqual([target.id]);
            expect(await search("  anna   ROMANO ")).toEqual([target.id]);
        });

        it("ignora gli accenti su entrambe le parole", async () => {
            const target = await insertCustomer({ firstName: "Nicolò", lastName: "Verdì" });

            expect(await search("Nicolo Verdi")).toEqual([target.id]);
        });

        it("accetta parole parziali", async () => {
            const target = await insertCustomer({ firstName: "Anna", lastName: "Romano" });
            await insertCustomer({ firstName: "Luca", lastName: "Verdi" });

            expect(await search("Ann Rom")).toEqual([target.id]);
        });

        it("serve che ogni parola corrisponda: una sola non basta", async () => {
            await insertCustomer({ firstName: "Anna", lastName: "Romano" });

            expect(await search("Anna Zzzz")).toEqual([]);
            expect(await search("Zzzz Romano")).toEqual([]);
        });

        it("una frase senza corrispondenze non trova niente", async () => {
            await insertCustomer({ firstName: "Anna", lastName: "Romano" });

            const result = await listCustomers({ page: 1, pageSize: 10, search: "Qqqq Zzzz" });

            expect(result).toEqual({ items: [], totalItems: 0 });
        });

        it("un telefono scritto con lo spazio si trova ancora", async () => {
            const target = await insertCustomer({ firstName: "Mario", phoneNumber: "+39 3000628318" });
            await insertCustomer();

            expect(await search("+39 3000628318")).toEqual([target.id]);
        });

        it("una città di due parole si trova ancora", async () => {
            const target = await insertCustomer({ firstName: "Mario", city: "La Spezia" });
            await insertCustomer();

            expect(await search("La Spezia")).toEqual([target.id]);
        });

        it("con una parola sola la ricerca resta quella di prima, id compreso", async () => {
            const target = await insertCustomer({ firstName: "Anna", lastName: "Romano" });
            await insertCustomer({ firstName: "Luca", lastName: "Verdi" });

            expect(await search("Romano")).toEqual([target.id]);
            expect(await search(String(target.id))).toEqual([target.id]);
        });
    });

    it("un numero trova il cliente con quell'id, non quelli che lo contengono", async () => {
        const customers = [];
        for (let index = 0; index < 12; index += 1) {
            customers.push(await insertCustomer());
        }

        expect(await search("1")).toEqual([customers[0].id]);
    });

    it("una ricerca senza corrispondenze non trova niente e conta zero", async () => {
        await insertCustomer({ firstName: "Qualcosa" });

        const result = await listCustomers({ page: 1, pageSize: 10, search: "nessuna-corrispondenza" });

        expect(result).toEqual({ items: [], totalItems: 0 });
    });

    it("il totale con la ricerca conta tutte le corrispondenze, non solo la pagina", async () => {
        for (let index = 0; index < 5; index += 1) {
            await insertCustomer({ firstName: "Zefiro" });
        }
        await insertCustomer();

        const result = await listCustomers({ page: 2, pageSize: 2, search: "zefiro" });

        expect(result).toMatchObject({ totalItems: 5 });
        expect(Array.isArray(result) ? [] : result.items).toHaveLength(2);
    });
});

describe("listCustomers: ordinamento e paginazione", () => {
    it("ordina per data di creazione, dal più recente se non si chiede altro", async () => {
        const middle = await insertCustomer({ created_at: new Date("2026-02-01T10:00:00Z") });
        const oldest = await insertCustomer({ created_at: new Date("2026-01-01T10:00:00Z") });
        const newest = await insertCustomer({ created_at: new Date("2026-03-01T10:00:00Z") });

        const result = await listCustomers({ page: 1, pageSize: 10 });
        const ascending = await listCustomers({ page: 1, pageSize: 10, sortOrder: "asc" });

        expect(Array.isArray(result) ? [] : result.items.map((item) => item.id)).toEqual([
            newest.id,
            middle.id,
            oldest.id,
        ]);
        expect(Array.isArray(ascending) ? [] : ascending.items.map((item) => item.id)).toEqual([
            oldest.id,
            middle.id,
            newest.id,
        ]);
    });

    it("ordina per nome e cognome", async () => {
        const bianchi = await insertCustomer({ firstName: "Anna", lastName: "Bianchi" });
        const rossi = await insertCustomer({ firstName: "Anna", lastName: "Rossi" });
        const senzaCognome = await insertCustomer({ firstName: "Bruno" });

        const result = await listCustomers({ page: 1, pageSize: 10, sortBy: "name", sortOrder: "asc" });

        expect(Array.isArray(result) ? [] : result.items.map((item) => item.id)).toEqual([
            bianchi.id,
            rossi.id,
            senzaCognome.id,
        ]);
    });

    it("pagina i risultati e conta tutte le righe", async () => {
        const customers = [];
        for (let day = 1; day <= 5; day += 1) {
            customers.push(await insertCustomer({ created_at: new Date(`2026-04-0${day}T10:00:00Z`) }));
        }

        const secondPage = await listCustomers({ page: 2, pageSize: 2 });
        const beyond = await listCustomers({ page: 4, pageSize: 2 });

        // Dal più recente: 5 4 | 3 2 | 1
        expect(secondPage).toMatchObject({ totalItems: 5, items: [{ id: customers[2].id }, { id: customers[1].id }] });
        expect(beyond).toEqual({ items: [], totalItems: 5 });
    });

    it("senza paginazione restituisce l'elenco intero", async () => {
        await insertCustomer();
        await insertCustomer();

        const result = await listCustomers({});

        expect(Array.isArray(result)).toBe(true);
        expect(result).toHaveLength(2);
    });
});

describe("clienti aziende", () => {
    it("il database rifiuta un'azienda senza ragione sociale e un privato con la ragione sociale", async () => {
        await expect(insertCustomer({ kind: "company", companyName: null })).rejects.toThrow();
        await expect(insertCustomer({ kind: "company", companyName: "   " })).rejects.toThrow();
        await expect(insertCustomer({ kind: "private", companyName: "Acme Srl" })).rejects.toThrow();
        await expect(insertCustomer({ kind: "ente" as never })).rejects.toThrow();
    });

    it("il filtro per tipo separa privati e aziende", async () => {
        const privato = await insertCustomer();
        const azienda = await insertCustomer({ kind: "company", companyName: "Acme Srl" });

        expect(await findIds({ kind: "company" })).toEqual([azienda.id]);
        expect(await findIds({ kind: "private" })).toEqual([privato.id]);
        expect(await findIds({})).toEqual([privato.id, azienda.id]);
    });

    it("la ricerca trova l'azienda per ragione sociale, anche senza accenti", async () => {
        const azienda = await insertCustomer({ kind: "company", companyName: "Caffè Perù Snc" });
        await insertCustomer();

        expect(await search("caffe peru")).toEqual([azienda.id]);
        expect(await search("Perù Snc")).toEqual([azienda.id]);
    });

    it("l'ordinamento per nome usa la ragione sociale per le aziende", async () => {
        const mario = await insertCustomer({ firstName: "Mario" });
        const zeta = await insertCustomer({ kind: "company", companyName: "Zeta Srl", firstName: "Anna" });
        const beta = await insertCustomer({ kind: "company", companyName: "Beta Srl", firstName: "Zoe" });

        const result = await listCustomers({ sortBy: "name", sortOrder: "asc" });
        const ids = (Array.isArray(result) ? result : result.items).map((item) => item.id);

        expect(ids).toEqual([beta.id, mario.id, zeta.id]);
    });

    it("un'azienda può diventare privato svuotando la ragione sociale", async () => {
        const azienda = await insertCustomer({ kind: "company", companyName: "Acme Srl" });

        const [updated] = await updateCustomerById(azienda.id, { kind: "private", companyName: null });

        expect(updated).toMatchObject({ kind: "private", companyName: null });
    });

    it("createCustomer salva tipo e ragione sociale", async () => {
        const [created] = await createCustomer({
            kind: "company",
            companyName: "Acme Srl",
            firstName: "Mario",
            phoneNumber: "0212345678",
        });

        expect(created).toMatchObject({ kind: "company", companyName: "Acme Srl" });
    });

    it("il nome è facoltativo per l'azienda ma obbligatorio per il privato (CHECK)", async () => {
        await expect(
            insertCustomer({ kind: "company", companyName: "Rossi Srl", firstName: null })
        ).resolves.toBeDefined();
        await expect(insertCustomer({ kind: "private", firstName: null })).rejects.toThrow();
        await expect(insertCustomer({ kind: "private", firstName: "  " })).rejects.toThrow();
    });

    it("il nome composto in SQL non ha spazi o parentesi vuote senza nome del referente", async () => {
        const senzaReferente = await insertCustomer({
            kind: "company",
            companyName: "Rossi Srl",
            firstName: null,
            lastName: null,
        });
        const soloCognome = await insertCustomer({
            kind: "company",
            companyName: "Rossi Srl",
            firstName: null,
            lastName: "Bianchi",
        });
        const rows = await db
            .select({ id: customerTable.id, name: customerName() })
            .from(customerTable)
            .where(inArray(customerTable.id, [senzaReferente.id, soloCognome.id]));
        const nameOf = (id: number) => rows.find((row) => row.id === id)?.name;

        expect(nameOf(senzaReferente.id)).toBe("Rossi Srl");
        expect(nameOf(soloCognome.id)).toBe("Rossi Srl (Bianchi)");
    });

    it("il nome composto in JS senza nome del referente", () => {
        expect(
            customerDisplayName({ kind: "company", companyName: "Rossi Srl", firstName: null, lastName: null })
        ).toBe("Rossi Srl");
        expect(
            customerDisplayName({ kind: "company", companyName: "Rossi Srl", firstName: null, lastName: "Bianchi" })
        ).toBe("Rossi Srl (Bianchi)");
    });

    it("il nome composto in JS segue la regola del nome in SQL", () => {
        const person = { firstName: "Mario", lastName: "Rossi" };

        expect(customerDisplayName({ kind: "private", companyName: null, ...person })).toBe("Mario Rossi");
        expect(customerDisplayName({ kind: "company", companyName: "Acme Srl", ...person })).toBe(
            "Acme Srl (Mario Rossi)"
        );
        expect(customerDisplayName({ kind: "company", companyName: "Acme Srl", firstName: "", lastName: null })).toBe(
            "Acme Srl"
        );
    });
});

describe("listCustomers: spareggio", () => {
    it.each(["name", "createdAt"] as const)("omonimi ordinati per %s: nessuna riga ripetuta", async (sortBy) => {
        const createdAt = new Date("2026-12-01T10:00:00Z");
        const rows = await db
            .insert(customerTable)
            .values(
                Array.from({ length: 12 }, () => ({
                    firstName: "Mario",
                    lastName: "Rossi",
                    phoneNumber: "333",
                    created_at: createdAt,
                }))
            )
            .returning({ id: customerTable.id });
        const ids = rows.map((row) => row.id).sort((a, b) => a - b);

        for (const sortOrder of ["asc", "desc"] as const) {
            const found: number[] = [];

            for (const page of [1, 2, 3]) {
                const result = await listCustomers({ page, pageSize: 4, sortBy, sortOrder });
                found.push(...(Array.isArray(result) ? [] : result.items.map((item) => item.id)));
            }

            expect(found).toEqual(sortOrder === "asc" ? ids : [...ids].reverse());
        }
    });
});
