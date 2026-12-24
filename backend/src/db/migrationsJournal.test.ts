import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve("drizzle");
const { entries } = JSON.parse(fs.readFileSync(path.join(migrationsDir, "meta/_journal.json"), "utf-8")) as {
    entries: { idx: number; when: number; tag: string }[];
};

/**
 * `when` è scritto a mano, e il migrator applica solo le migrazioni più nuove dell'ultima già
 * applicata: una con `when` più basso verrebbe saltata in silenzio sui database esistenti.
 */
describe("registro delle migrazioni", () => {
    it("ha date sempre crescenti e numeri in sequenza", () => {
        const wrong = entries.filter(
            (entry, index) => entry.idx !== index || (index > 0 && entry.when <= entries[index - 1].when)
        );

        expect(wrong.map((entry) => entry.tag)).toEqual([]);
    });

    it("elenca tutti e soli i file .sql della cartella", () => {
        const files = fs.readdirSync(migrationsDir).filter((name) => name.endsWith(".sql"));

        expect(entries.map((entry) => `${entry.tag}.sql`).sort()).toEqual(files.sort());
    });
});
