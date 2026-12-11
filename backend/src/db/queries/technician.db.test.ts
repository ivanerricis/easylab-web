import { describe, expect, it } from "vitest";
import { insertTechnician } from "../../test/db/fixtures";
import { listTechnicians } from "./technician";

const findIds = async (params: Omit<Parameters<typeof listTechnicians>[0], "page" | "pageSize">) => {
    const result = await listTechnicians({ page: 1, pageSize: 100, ...params });

    if (Array.isArray(result)) {
        throw new Error("attesa una lista paginata");
    }

    return result.items.map((item) => item.id).sort((a, b) => a - b);
};

const search = (text: string) => findIds({ search: text });
/** Gli id nell'ordine in cui il server li restituisce (qui l'ordine è proprio ciò che si prova). */
const orderedIds = async (params: Omit<Parameters<typeof listTechnicians>[0], "page" | "pageSize">) => {
    const result = await listTechnicians({ page: 1, pageSize: 100, ...params });

    return Array.isArray(result) ? [] : result.items.map((item) => item.id);
};

describe("listTechnicians: ricerca libera", () => {
    it.each([
        ["il nome", { firstName: "Zefirino" }],
        ["il cognome", { firstName: "Mario", lastName: "Zefirelli" }],
        ["il telefono", { firstName: "Mario", phoneNumber: "333 999 0001" }],
        ["la partita IVA", { firstName: "Mario", vatNumber: "IT99900011" }],
    ])("trova per %s", async (label, values) => {
        const target = await insertTechnician(values);
        await insertTechnician();

        const text = label.includes("telefono") ? "999 0001" : label.includes("IVA") ? "99900011" : "zefir";
        expect(await search(text)).toEqual([target.id]);
    });

    it("non distingue maiuscole e minuscole", async () => {
        const target = await insertTechnician({ firstName: "ZEFIRO" });

        expect(await search("zefiro")).toEqual([target.id]);
    });

    it("un numero trova il tecnico con quell'id, non quelli che lo contengono", async () => {
        const technicians = [];
        for (let index = 0; index < 12; index += 1) {
            technicians.push(await insertTechnician());
        }

        expect(await search("1")).toEqual([technicians[0].id]);
    });

    it("una ricerca senza corrispondenze non trova niente e conta zero", async () => {
        await insertTechnician({ firstName: "Qualcosa" });

        const result = await listTechnicians({ page: 1, pageSize: 10, search: "nessuna-corrispondenza" });

        expect(result).toEqual({ items: [], totalItems: 0 });
    });
});

describe("listTechnicians: ordinamento e paginazione", () => {
    it("ordina sempre per nome e cognome", async () => {
        const bianchi = await insertTechnician({ firstName: "Anna", lastName: "Bianchi" });
        const rossi = await insertTechnician({ firstName: "Anna", lastName: "Rossi" });
        const senzaCognome = await insertTechnician({ firstName: "Bruno" });

        const result = await listTechnicians({ page: 1, pageSize: 10 });

        expect(Array.isArray(result) ? [] : result.items.map((item) => item.id)).toEqual([
            bianchi.id,
            rossi.id,
            senzaCognome.id,
        ]);
    });

    it("pagina i risultati e conta tutte le righe", async () => {
        const technicians = [
            await insertTechnician({ firstName: "A" }),
            await insertTechnician({ firstName: "B" }),
            await insertTechnician({ firstName: "C" }),
            await insertTechnician({ firstName: "D" }),
            await insertTechnician({ firstName: "E" }),
        ];

        const secondPage = await listTechnicians({ page: 2, pageSize: 2 });
        const beyond = await listTechnicians({ page: 4, pageSize: 2 });

        expect(secondPage).toMatchObject({
            totalItems: 5,
            items: [{ id: technicians[2].id }, { id: technicians[3].id }],
        });
        expect(beyond).toEqual({ items: [], totalItems: 5 });
    });

    it("senza paginazione restituisce l'elenco intero", async () => {
        await insertTechnician();
        await insertTechnician();

        const result = await listTechnicians({});

        expect(Array.isArray(result)).toBe(true);
        expect(result).toHaveLength(2);
    });
});

describe("listTechnicians: ordinamento dalle intestazioni", () => {
    it("di serie per nome e poi cognome", async () => {
        const mario = await insertTechnician({ firstName: "Mario", lastName: "Zeta" });
        const anna = await insertTechnician({ firstName: "Anna", lastName: "Verdi" });
        const marioAlfa = await insertTechnician({ firstName: "Mario", lastName: "Alfa" });

        expect(await orderedIds({})).toEqual([anna.id, marioAlfa.id, mario.id]);
    });

    it("per nome e per cognome, nei due versi", async () => {
        const mario = await insertTechnician({ firstName: "Mario", lastName: "Alfa" });
        const anna = await insertTechnician({ firstName: "Anna", lastName: "Zeta" });
        const luca = await insertTechnician({ firstName: "Luca", lastName: "Mori" });

        expect(await orderedIds({ sortBy: "firstName", sortOrder: "desc" })).toEqual([mario.id, luca.id, anna.id]);
        expect(await orderedIds({ sortBy: "lastName", sortOrder: "asc" })).toEqual([mario.id, luca.id, anna.id]);
        expect(await orderedIds({ sortBy: "lastName", sortOrder: "desc" })).toEqual([anna.id, luca.id, mario.id]);
    });

    it("per id e per data di creazione", async () => {
        const old = await insertTechnician({ firstName: "Zeta", created_at: new Date("2020-01-01T00:00:00Z") });
        const recent = await insertTechnician({ firstName: "Alfa", created_at: new Date("2024-01-01T00:00:00Z") });

        expect(await orderedIds({ sortBy: "createdAt", sortOrder: "desc" })).toEqual([recent.id, old.id]);
        expect(await orderedIds({ sortBy: "createdAt", sortOrder: "asc" })).toEqual([old.id, recent.id]);
        expect(await orderedIds({ sortBy: "id", sortOrder: "desc" })).toEqual([recent.id, old.id]);
    });

    it("un campo fuori elenco vale l'ordine di serie e non arriva alla query", async () => {
        const zeta = await insertTechnician({ firstName: "Zeta" });
        const alfa = await insertTechnician({ firstName: "Alfa" });

        expect(await orderedIds({ sortBy: "password; drop table x", sortOrder: "desc" })).toEqual([alfa.id, zeta.id]);
    });

    it("il verso decrescente tiene stabile la paginazione a parità di valore", async () => {
        const rows = [] as { id: number }[];
        for (let index = 0; index < 5; index += 1) {
            rows.push(await insertTechnician({ firstName: "Uguale", lastName: "Uguale" }));
        }

        const first = await listTechnicians({ page: 1, pageSize: 3, sortBy: "firstName", sortOrder: "desc" });
        const second = await listTechnicians({ page: 2, pageSize: 3, sortBy: "firstName", sortOrder: "desc" });
        const ids = [first, second].flatMap((result) =>
            Array.isArray(result) ? [] : result.items.map((row) => row.id)
        );

        expect([...ids].sort((a, b) => a - b)).toEqual(rows.map((row) => row.id));
    });
});
