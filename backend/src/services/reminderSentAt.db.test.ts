import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// La migrazione 0075 su un database con avvisi già mandati: un database a parte, fermo a 0074,
// riempito e poi aggiornato. Dopo l'aggiornamento non deve ripartire nessuna email.
vi.mock("./emailManager", () => ({
    isEmailConfigured: vi.fn(async () => true),
    sendEmail: vi.fn(),
}));

vi.mock("./notificationManager", () => ({
    recordNotification: vi.fn(async () => true),
}));

vi.mock("../config/lab", () => ({
    getLabConfig: vi.fn(async () => ({ labName: "EasyLab" })),
    getAppTimeZone: vi.fn(async () => "Europe/Rome"),
}));

// I servizi parlano con il database migrato, non con quello degli altri test.
vi.mock("../db", async () => {
    const { Pool } = await import("pg");
    const { drizzle } = await import("drizzle-orm/node-postgres");
    const url = new URL(process.env.DATABASE_URL as string);
    url.pathname = `${url.pathname.replace(/_test$/, "")}_migr_test`;
    const pool = new Pool({ connectionString: url.toString() });

    return { pool, db: drizzle(pool) };
});

import { pool } from "../db";
import { checkContractInvoiceReminders } from "./contractInvoiceReminder";
import { sendEmail } from "./emailManager";
import { checkRentalBillings } from "./rentalBilling";

const migrationsFolder = path.resolve(__dirname, "..", "..", "drizzle");

const maintenanceUrl = new URL(process.env.DATABASE_URL as string);
maintenanceUrl.pathname = "/postgres";

const name = `${new URL(process.env.DATABASE_URL as string).pathname.slice(1).replace(/_test$/, "")}_migr_test`;
const maintenance = new Pool({ connectionString: maintenanceUrl.toString() });
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "migrazioni-0074-"));

beforeAll(async () => {
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.query(`CREATE DATABASE "${name}"`);

    fs.cpSync(migrationsFolder, temp, { recursive: true });
    const journalPath = path.join(temp, "meta", "_journal.json");
    const journal = JSON.parse(fs.readFileSync(journalPath, "utf8")) as { entries: { idx: number }[] };
    journal.entries = journal.entries.filter((entry) => entry.idx <= 74);
    fs.writeFileSync(journalPath, JSON.stringify(journal));
    await migrate(drizzle(pool), { migrationsFolder: temp });

    // SQL a mano: lo schema di Drizzle ha già `sent_at`, che qui non esiste ancora.
    await pool.query(`
        INSERT INTO customer (first_name, phone_number) VALUES ('Mario', '000');
        INSERT INTO provider (provider_name, email, phone_number) VALUES ('Fornitore', 'f@example.test', '111');
        INSERT INTO contract (type, status, term_months, billing_months, start_date, customer_id, provider_id)
        VALUES ('rental', 'active', 12, 3, '2027-01-01', 1, 1),
               ('assistance', 'active', 12, NULL, '2027-01-01', 1, 1);
        INSERT INTO assistance (contract_id, package, included_hours, price_cents) VALUES (2, 'ready_20', 20, 50000);
        INSERT INTO rental_billing_alert (contract_id, due_date, notified_at)
        VALUES (1, '2027-04-01', now() - interval '1 day'), (1, '2027-07-01', now() - interval '1 day');
        INSERT INTO contract_invoice_reminder (contract_id, period_start, created_at)
        VALUES (2, '2027-01-01', now() - interval '1 day');
    `);

    await migrate(drizzle(pool), { migrationsFolder });
}, 120_000);

afterAll(async () => {
    await pool.end();
    await maintenance.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    await maintenance.end();
    fs.rmSync(temp, { recursive: true, force: true });
});

describe("migrazione 0075", () => {
    it("segna conclusi gli avvisi esistenti: il primo controllo non manda nulla", async () => {
        const { rows } = await pool.query(`
            SELECT sent_at = notified_at AS same FROM rental_billing_alert
            UNION ALL SELECT sent_at = created_at FROM contract_invoice_reminder
        `);
        expect(rows).toEqual([{ same: true }, { same: true }, { same: true }]);

        // Luglio: la scadenza di aprile è passata, quella di luglio è nella finestra.
        const now = new Date("2027-06-29T12:00:00Z");
        expect(await checkRentalBillings(now)).toBe(0);
        expect(await checkContractInvoiceReminders(now)).toBe(0);
        expect(sendEmail).not.toHaveBeenCalled();

        // Controprova: senza il riempimento le stesse righe ripartirebbero.
        await pool.query(`
            UPDATE rental_billing_alert SET sent_at = NULL;
            UPDATE contract_invoice_reminder SET sent_at = NULL;
        `);
        expect(await checkRentalBillings(now)).toBe(2);
        expect(await checkContractInvoiceReminders(now)).toBe(1);
        expect(sendEmail).toHaveBeenCalledTimes(3);
    });
});
