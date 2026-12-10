import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * La migrazione 0066 (`lab_replaces_report`) sul database vero, con dati.
 *
 * Il test crea un database a parte, applica le migrazioni fino alla 0065 (una cartella temporanea
 * con le stesse SQL e il giornale tagliato), ci inserisce report e interventi com'erano prima,
 * esegue la 0066 e controlla il risultato. Il database di test normale non basta: ha già tutte le
 * migrazioni applicate a tabelle vuote.
 */
const drizzleFolder = path.resolve(__dirname, "..", "..", "drizzle");
const migrationTag = "0066_lab_replaces_report";

const baseUrl = new URL(process.env.DATABASE_URL ?? "");
const migrationDbName = `${decodeURIComponent(baseUrl.pathname.slice(1)).replace(/_test$/, "")}_mig0066_test`;

const urlFor = (database: string) => {
    const url = new URL(baseUrl);
    url.pathname = `/${database}`;
    return url.toString();
};

let pool: Pool;
let tmpFolder: string;

/** Un valore scalare da una query: la prima colonna della prima riga. */
const scalar = async <T = number>(sql: string): Promise<T> => {
    const { rows } = await pool.query(sql);

    return Object.values(rows[0])[0] as T;
};

beforeAll(async () => {
    const maintenance = new Pool({ connectionString: urlFor("postgres") });

    try {
        await maintenance.query(`DROP DATABASE IF EXISTS "${migrationDbName}" WITH (FORCE)`);
        await maintenance.query(`CREATE DATABASE "${migrationDbName}"`);
    } finally {
        await maintenance.end();
    }

    // Le migrazioni fino alla 0065: stesse SQL, giornale tagliato prima della 0066.
    tmpFolder = fs.mkdtempSync(path.join(os.tmpdir(), "masso-mig0066-"));
    fs.mkdirSync(path.join(tmpFolder, "meta"));
    const journal = JSON.parse(fs.readFileSync(path.join(drizzleFolder, "meta", "_journal.json"), "utf-8"));
    journal.entries = journal.entries.filter((entry: { tag: string }) => entry.tag < migrationTag);
    fs.writeFileSync(path.join(tmpFolder, "meta", "_journal.json"), JSON.stringify(journal));

    for (const entry of journal.entries as { tag: string }[]) {
        fs.copyFileSync(path.join(drizzleFolder, `${entry.tag}.sql`), path.join(tmpFolder, `${entry.tag}.sql`));
    }

    pool = new Pool({ connectionString: urlFor(migrationDbName) });
    await migrate(drizzle(pool), { migrationsFolder: tmpFolder });
}, 120_000);

afterAll(async () => {
    await pool?.end();
    fs.rmSync(tmpFolder, { recursive: true, force: true });

    const maintenance = new Pool({ connectionString: urlFor("postgres") });

    try {
        await maintenance.query(`DROP DATABASE IF EXISTS "${migrationDbName}" WITH (FORCE)`);
    } finally {
        await maintenance.end();
    }
}, 60_000);

describe("migrazione 0066: i report diventano laboratori", () => {
    it("sposta report, tecnico, cassa e riferimenti #N, e toglie le tabelle dei report", async () => {
        // --- Prima: dati come li lascia la 0065 ---------------------------------------------------
        await pool.query(`
            INSERT INTO customer (first_name, phone_number) VALUES ('Mario', '111'), ('Anna', '222');
            INSERT INTO collaborator (first_name) VALUES ('Luigi');
            INSERT INTO technician (first_name) VALUES ('Paolo');
            INSERT INTO device (name) VALUES ('Notebook');
            INSERT INTO issue (description) VALUES ('Non si accende');
        `);
        // Interventi già esistenti: uno in sede, e un laboratorio vecchio con gli orari e senza dispositivo.
        await pool.query(`
            INSERT INTO intervention (type, intervention_date, customer_id, collaborator_id, status, settlement, payment_method, price, problem, description, start_time, end_time, invoice_number, invoice_date)
            VALUES ('customer_site', '2026-02-01', 1, 1, 'completed', 'invoiced', 'card', 80, 'p', 'd', '09:00', '10:00', '77', '2026-12-01');
            INSERT INTO intervention (type, intervention_date, customer_id, collaborator_id, status, settlement, price, problem, description, start_time, end_time)
            VALUES ('lab', '2026-02-02', 2, 1, 'completed', 'not_due', NULL, 'vecchio lab', 'fatto', '09:00', '10:00');
        `);
        // I report, creati in ordine diverso dagli id: il numero nuovo segue `created_at`, non l'id.
        await pool.query(`
            INSERT INTO report (id, device_id, issue_id, customer_id, collaborator_id, settlement, payment_method, price, note, password, issue_description, service_description, data_backup, charger, alerted, picked_up, created_at, updated_at, invoice_number, invoice_date)
            VALUES
              -- 10: chiuso e pagato in contanti, col tecnico; creato per ultimo (a Roma è già il 4 marzo)
              (10, 1, 1, 1, 1, 'paid', 'cash', 50, 'nota10', 'pw10', 'schermo', 'sostituito', true, true, true, true, '2026-03-03 23:30:00', '2026-03-04 08:00:00', NULL, NULL),
              -- 11: aperto, senza collaboratore, prezzo 0; creato per primo
              (11, 1, 1, 2, NULL, NULL, 'non_paid', 0, NULL, NULL, NULL, NULL, false, false, false, false, '2026-03-01 10:00:00', NULL, NULL, NULL),
              -- 12: non dovuto (prezzo 0 nei report)
              (12, 1, 1, 2, 1, 'not_due', 'non_paid', 0, NULL, NULL, 'x', NULL, false, false, false, false, '2026-03-02 10:00:00', NULL, NULL, NULL),
              -- 13: fatturato con la stessa fattura dell'intervento in sede 77 (stesso cliente e data)
              (13, 1, 1, 1, 1, 'invoiced', 'non_paid', 120, NULL, NULL, 'y', 'z', false, false, false, false, '2026-03-02 11:00:00', NULL, '77', '2026-12-01');
            INSERT INTO report_technician (report_id, technician_id, price) VALUES (10, 1, 30);
        `);
        await pool.query(`
            INSERT INTO cash_movement (kind, amount_cents, report_id) VALUES ('report', 8000, 10);
            INSERT INTO cash_movement (kind, amount_cents, reason) VALUES
              ('deposit', 1000, 'Acconto del report #10 e del #11, mai il #999'),
              ('withdrawal', 500, 'Spesa senza riferimenti');
        `);

        const priceBefore = Number(await scalar("SELECT sum(price) FROM report"));
        const interventionsBefore = Number(await scalar("SELECT count(*) FROM intervention"));
        const cashBefore = Number(await scalar("SELECT sum(amount_cents) FROM cash_movement"));
        const maxInterventionBefore = Number(await scalar("SELECT max(id) FROM intervention"));

        // --- La migrazione, come la esegue il migrator: statement per statement, in una transazione -
        const sql = fs.readFileSync(path.join(drizzleFolder, `${migrationTag}.sql`), "utf-8");
        const client = await pool.connect();

        try {
            await client.query("BEGIN");

            for (const statement of sql.split("--> statement-breakpoint")) {
                await client.query(statement);
            }

            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }

        // --- Dopo ------------------------------------------------------------------------------------
        expect(await scalar("SELECT to_regclass('report')::text")).toBeNull();
        expect(await scalar("SELECT to_regclass('report_technician')::text")).toBeNull();

        // Il numero nuovo segue la creazione: 11 (1 mar), 12 (2 mar 10:00), 13 (2 mar 11:00), 10 (3 mar 23:30).
        const map = (
            await pool.query(
                "SELECT report_id, intervention_id, was_open FROM report_migration_map ORDER BY intervention_id"
            )
        ).rows;
        expect(map.map((row) => row.report_id)).toEqual([11, 12, 13, 10]);
        expect(map.map((row) => row.was_open)).toEqual([true, false, false, false]);
        expect(map.every((row) => row.intervention_id > maxInterventionBefore)).toBe(true);
        expect(Number(await scalar("SELECT count(*) FROM intervention"))).toBe(interventionsBefore + 4);

        const byReport = async (reportId: number) =>
            (
                await pool.query(
                    `SELECT i.*, to_char(i.intervention_date, 'YYYY-MM-DD') AS day, to_char(i.created_at, 'YYYY-MM-DD HH24:MI:SS') AS created_text FROM intervention i JOIN report_migration_map m ON m.intervention_id = i.id WHERE m.report_id = $1`,
                    [reportId]
                )
            ).rows[0];

        const closed = await byReport(10);
        expect(closed).toMatchObject({
            type: "lab",
            status: "completed",
            settlement: "paid",
            payment_method: "cash",
            price: 50,
            problem: "schermo",
            description: "sostituito",
            note: "nota10",
            password: "pw10",
            data_backup: true,
            charger: true,
            alerted: true,
            picked_up: true,
            technician_id: 1,
            technician_price: 30,
            collaborator_id: 1,
            start_time: null,
            end_time: null,
        });
        // Il giorno è quello di Roma (le 23:30 UTC del 3 marzo sono già il 4), `created_at` resta com'era.
        expect(closed.day).toBe("2026-03-04");
        expect(closed.created_text).toBe("2026-03-03 23:30:00");

        const open = await byReport(11);
        expect(open).toMatchObject({
            status: "scheduled",
            settlement: null,
            collaborator_id: null,
            price: 0,
            technician_id: null,
        });

        // Non dovuto: il prezzo 0 dei report diventa nessun prezzo.
        expect(await byReport(12)).toMatchObject({ settlement: "not_due", price: null });

        // La fattura condivisa resta com'era: stesso numero e stessa data sul laboratorio e sull'intervento in sede.
        const invoiced = await byReport(13);
        expect(invoiced).toMatchObject({ settlement: "invoiced", invoice_number: "77" });
        expect(Number(await scalar("SELECT count(*) FROM intervention WHERE invoice_number = '77'"))).toBe(2);

        // La somma dei prezzi non cambia (non dovuto: 0 -> NULL), né quella della cassa.
        const labPrice = Number(
            await scalar(
                "SELECT sum(price) FROM intervention WHERE id IN (SELECT intervention_id FROM report_migration_map)"
            )
        );
        expect(labPrice).toBe(priceBefore);
        expect(Number(await scalar("SELECT sum(amount_cents) FROM cash_movement"))).toBe(cashBefore);

        // La cassa: la riga del report è dell'intervento nuovo, e `#N` punta ai numeri nuovi.
        const cash = (
            await pool.query("SELECT kind, amount_cents, intervention_id, reason FROM cash_movement ORDER BY id")
        ).rows;
        expect(cash[0]).toMatchObject({
            kind: "intervention",
            amount_cents: 8000,
            intervention_id: closed.id,
            reason: null,
        });
        expect(cash[1].reason).toBe(`Acconto del report #${closed.id} e del #${open.id}, mai il #999`);
        expect(cash[2].reason).toBe("Spesa senza riferimenti");
        expect(
            await scalar(
                "SELECT count(*)::int FROM information_schema.columns WHERE table_name = 'cash_movement' AND column_name = 'report_id'"
            )
        ).toBe(0);

        // Il laboratorio che c'era già: senza orari, con la voce «Non specificato» e il difetto «Altro».
        const oldLab = (
            await pool.query(
                "SELECT i.*, d.name AS device, s.description AS issue FROM intervention i JOIN device d ON d.id = i.device_id JOIN issue s ON s.id = i.issue_id WHERE i.problem = 'vecchio lab'"
            )
        ).rows[0];
        expect(oldLab).toMatchObject({ start_time: null, end_time: null, device: "Non specificato", issue: "Altro" });

        // I vincoli nuovi ci sono e reggono.
        await expect(
            pool.query("UPDATE intervention SET device_id = NULL WHERE id = $1", [closed.id])
        ).rejects.toMatchObject({
            constraint: "intervention_lab_device_issue_check",
        });
        await expect(
            pool.query("UPDATE intervention SET start_time = '09:00' WHERE id = $1", [closed.id])
        ).rejects.toMatchObject({
            constraint: "intervention_lab_times_check",
        });
    }, 120_000);
});
