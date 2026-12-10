-- L'entità «report» sparisce: i report diventano interventi di tipo `lab` (laboratorio), che
-- acquistano tutto ciò che il report aveva in più (dispositivo e difetto dai cataloghi, password,
-- caricatore, backup, avvisato, ritirato, tecnico esterno con il suo prezzo). La migrazione è
-- DEFINITIVA e in una sola transazione: sposta i dati, poi elimina `report` e `report_technician`.
--
-- Conteggi di produzione del 2026-12-10: 191 report, 20 aperti, 17 aperti senza collaboratore (da qui
-- il collaboratore facoltativo sul laboratorio aperto), 11 con tecnico esterno, 0 righe di cassa da
-- report, 0 causali con `#N`, 0 fatture condivise fra report e interventi, 0 interventi `lab`
-- esistenti (il ripiego sui lab vecchi serve solo a sviluppo e test), id massimo degli interventi
-- 207: i report diventano circa #208-#398. La riscrittura dei `#N` e il passaggio della cassa restano
-- comunque (costano poco e il ripristino di un backup vecchio può averne bisogno).
--
-- Decisioni (concordate il 2026-12-10):
--  * ogni report diventa un intervento con un NUMERO NUOVO, che segue la sequenza degli interventi
--    nell'ordine di creazione dei report (`created_at`, poi `id`); nessuna colonna conserva il vecchio
--    numero. L'elenco vecchio -> nuovo sta nella tabella `report_migration_map`, che serve a
--    stampare l'elenco dei report aperti e a riscrivere i `#N` della cassa; una release successiva
--    la elimina (docs/BACKLOG.md);
--  * il laboratorio non ha orari (inizio e fine sempre NULL), nemmeno quelli dei lab già esistenti;
--  * il collaboratore è facoltativo finché il laboratorio è aperto, obbligatorio alla chiusura;
--  * il prezzo del laboratorio resta in ogni stato tranne «non dovuto» (nei report era 0, qui NULL):
--    la somma dei prezzi non cambia. Il tecnico esterno e il suo compenso passano nelle colonne
--    `technician_id` e `technician_price`;
--  * i `#N` scritti a mano nelle causali della cassa (aggiunte e prelievi) rimandano ai nuovi numeri;
--    un `#N` che non corrisponde ad alcun report (eliminato nel frattempo) resta com'è.
--
-- Gli interventi `lab` che esistevano già non hanno dispositivo né difetto, che ora sono
-- obbligatori per il laboratorio: ricevono la voce «Non specificato» del catalogo dispositivi e il
-- difetto «Altro» (due righe di catalogo create solo se mancano e solo se serve), così il vincolo
-- regge senza inventare dati; il testo del problema che avevano resta nel campo `problem`.
--
-- Fusione dei dati: ogni report passa tutto (note, password, descrizioni, caselle, pagamento,
-- chiusura, fattura, date di creazione e modifica); le righe di cassa dei report passano
-- all'intervento nuovo con data, importo e utente invariati.

-- 1. Le colonne del laboratorio sull'intervento, valide solo con `type = 'lab'` (vincoli più sotto).
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "device_id" integer;--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "issue_id" integer;--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "password" varchar(255);--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "data_backup" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "charger" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "alerted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "picked_up" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "technician_id" integer;--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "technician_price" integer;--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT IF EXISTS "intervention_device_id_device_id_fk";--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_device_id_device_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."device"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT IF EXISTS "intervention_issue_id_issue_id_fk";--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_issue_id_issue_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."issue"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT IF EXISTS "intervention_technician_id_technician_id_fk";--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_technician_id_technician_id_fk" FOREIGN KEY ("technician_id") REFERENCES "public"."technician"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Il collaboratore diventa facoltativo (solo sul laboratorio aperto: vincolo più sotto).
ALTER TABLE "intervention" ALTER COLUMN "collaborator_id" DROP NOT NULL;--> statement-breakpoint
-- 2. La mappa vecchio numero -> nuovo numero. Temporanea: la elimina una release successiva.
CREATE TABLE IF NOT EXISTS "report_migration_map" (
	"report_id" integer PRIMARY KEY NOT NULL,
	"intervention_id" integer NOT NULL,
	"was_open" boolean NOT NULL,
	CONSTRAINT "report_migration_map_intervention_id_unique" UNIQUE("intervention_id")
);--> statement-breakpoint
-- 3. I lab già esistenti: senza orari, e con dispositivo e difetto di ripiego (vedi sopra).
UPDATE "intervention" SET "start_time" = NULL, "end_time" = NULL
WHERE "type" = 'lab' AND ("start_time" IS NOT NULL OR "end_time" IS NOT NULL);--> statement-breakpoint
INSERT INTO "device" ("name")
SELECT 'Non specificato'
WHERE EXISTS (SELECT 1 FROM "intervention" WHERE "type" = 'lab' AND "device_id" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "device" WHERE lower("name") = 'non specificato');--> statement-breakpoint
INSERT INTO "issue" ("description")
SELECT 'Altro'
WHERE EXISTS (SELECT 1 FROM "intervention" WHERE "type" = 'lab' AND "issue_id" IS NULL)
  AND NOT EXISTS (SELECT 1 FROM "issue" WHERE lower("description") = 'altro');--> statement-breakpoint
UPDATE "intervention" SET "device_id" = (SELECT min("id") FROM "device" WHERE lower("name") = 'non specificato')
WHERE "type" = 'lab' AND "device_id" IS NULL;--> statement-breakpoint
UPDATE "intervention" SET "issue_id" = (SELECT min("id") FROM "issue" WHERE lower("description") = 'altro')
WHERE "type" = 'lab' AND "issue_id" IS NULL;--> statement-breakpoint
-- 4. I report diventano interventi, uno alla volta nell'ordine di creazione: così i numeri nuovi
-- seguono quell'ordine. `intervention_date` è il giorno di creazione nel fuso del laboratorio
-- (`created_at` è un `timestamp` in UTC). Lo stato segue la chiusura (aperto senza, completato con);
-- Non dovuto passa da prezzo 0 a nessun prezzo; il tecnico esterno passa nelle colonne nuove.
DO $migrate_reports$
DECLARE
    r record;
    new_id integer;
BEGIN
    IF to_regclass('public.report') IS NULL THEN
        RETURN;
    END IF;

    FOR r IN
        SELECT rep.*, rt."technician_id" AS tech_id, rt."price" AS tech_price
        FROM "report" rep
        LEFT JOIN "report_technician" rt ON rt."report_id" = rep."id"
        WHERE NOT EXISTS (SELECT 1 FROM "report_migration_map" m WHERE m."report_id" = rep."id")
        ORDER BY rep."created_at", rep."id"
    LOOP
        INSERT INTO "intervention" (
            "type", "description", "problem", "note", "price", "payment_method", "settlement",
            "invoice_number", "invoice_date", "status", "intervention_date", "customer_id",
            "collaborator_id", "device_id", "issue_id", "password", "data_backup", "charger",
            "alerted", "picked_up", "technician_id", "technician_price", "created_at", "updated_at"
        ) VALUES (
            'lab', r."service_description", r."issue_description", r."note",
            CASE WHEN r."settlement" = 'not_due' THEN NULL ELSE r."price" END,
            r."payment_method", r."settlement", r."invoice_number", r."invoice_date",
            CASE WHEN r."settlement" IS NULL THEN 'scheduled' ELSE 'completed' END,
            (r."created_at" AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Rome')::date,
            r."customer_id", r."collaborator_id", r."device_id", r."issue_id", r."password",
            r."data_backup", r."charger", r."alerted", r."picked_up", r.tech_id, r.tech_price,
            r."created_at", r."updated_at"
        ) RETURNING "id" INTO new_id;

        INSERT INTO "report_migration_map" ("report_id", "intervention_id", "was_open")
        VALUES (r."id", new_id, r."settlement" IS NULL);
    END LOOP;
END
$migrate_reports$;--> statement-breakpoint
-- 5. La cassa. Le righe dei report passano all'intervento nuovo (stesso importo, data e utente).
DO $migrate_cash$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'cash_movement' AND column_name = 'report_id'
    ) THEN
        EXECUTE 'UPDATE "cash_movement" c
            SET "kind" = ''intervention'', "intervention_id" = m."intervention_id", "report_id" = NULL
            FROM "report_migration_map" m
            WHERE c."kind" = ''report'' AND c."report_id" = m."report_id"';
    END IF;
END
$migrate_cash$;--> statement-breakpoint
-- I `#N` delle causali manuali: ogni numero citato che è un report passa al numero nuovo. Si passa
-- da un segnaposto (chr(1) dopo il `#`) perché due sostituzioni di fila non si mangino a vicenda
-- (il report 5 che diventa 12 non deve poi diventare quello che era il report 12).
DO $migrate_refs$
DECLARE
    c record;
    ref record;
    new_reason text;
    new_id_ref integer;
BEGIN
    FOR c IN
        SELECT "id", "reason" FROM "cash_movement"
        WHERE "kind" IN ('deposit', 'withdrawal') AND "reason" ~ '#[0-9]'
    LOOP
        new_reason := c."reason";

        FOR ref IN
            SELECT DISTINCT (mm[1])::bigint AS old_number
            FROM regexp_matches(c."reason", '#([0-9]{1,10})(?![0-9])', 'g') AS mm
        LOOP
            new_id_ref := NULL;
            SELECT m."intervention_id" INTO new_id_ref
            FROM "report_migration_map" m WHERE m."report_id" = ref.old_number;

            IF new_id_ref IS NOT NULL THEN
                new_reason := regexp_replace(
                    new_reason,
                    '#' || ref.old_number::text || '(?![0-9])',
                    '#' || chr(1) || new_id_ref::text,
                    'g'
                );
            END IF;
        END LOOP;

        new_reason := replace(new_reason, chr(1), '');

        IF new_reason <> c."reason" THEN
            UPDATE "cash_movement" SET "reason" = new_reason WHERE "id" = c."id";
        END IF;
    END LOOP;
END
$migrate_refs$;--> statement-breakpoint
-- 6. Via i report. Prima i vincoli della cassa che nominano `report_id`, poi la colonna.
ALTER TABLE "cash_movement" DROP CONSTRAINT IF EXISTS "cash_movement_kind_check";--> statement-breakpoint
ALTER TABLE "cash_movement" DROP CONSTRAINT IF EXISTS "cash_movement_reference_check";--> statement-breakpoint
ALTER TABLE "cash_movement" DROP CONSTRAINT IF EXISTS "cash_movement_reason_check";--> statement-breakpoint
ALTER TABLE "cash_movement" DROP COLUMN IF EXISTS "report_id";--> statement-breakpoint
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_kind_check" CHECK ("cash_movement"."kind" IN ('intervention', 'deposit', 'withdrawal'));--> statement-breakpoint
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_reference_check" CHECK (("cash_movement"."kind" = 'intervention' AND "cash_movement"."intervention_id" IS NOT NULL)
                OR ("cash_movement"."kind" IN ('deposit', 'withdrawal') AND "cash_movement"."intervention_id" IS NULL));--> statement-breakpoint
ALTER TABLE "cash_movement" ADD CONSTRAINT "cash_movement_reason_check" CHECK (("cash_movement"."kind" IN ('deposit', 'withdrawal') AND "cash_movement"."reason" IS NOT NULL AND length(btrim("cash_movement"."reason")) > 0)
                OR ("cash_movement"."kind" = 'intervention' AND "cash_movement"."reason" IS NULL));--> statement-breakpoint
DROP TABLE IF EXISTS "report_technician";--> statement-breakpoint
DROP TABLE IF EXISTS "report";--> statement-breakpoint
-- 7. Le regole del laboratorio, ora che i dati le rispettano.
-- Il collaboratore manca solo su un laboratorio ancora aperto.
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_collaborator_check" CHECK ("intervention"."collaborator_id" IS NOT NULL OR ("intervention"."type" = 'lab' AND "intervention"."settlement" IS NULL));--> statement-breakpoint
-- Dispositivo e difetto ci sono esattamente sul laboratorio.
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_lab_device_issue_check" CHECK (("intervention"."type" = 'lab') = ("intervention"."device_id" IS NOT NULL AND "intervention"."issue_id" IS NOT NULL)
                AND ("intervention"."device_id" IS NULL) = ("intervention"."issue_id" IS NULL));--> statement-breakpoint
-- Gli altri campi del laboratorio restano vuoti sugli altri tipi.
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_lab_only_fields_check" CHECK ("intervention"."type" = 'lab' OR ("intervention"."password" IS NULL AND NOT "intervention"."data_backup" AND NOT "intervention"."charger" AND NOT "intervention"."alerted" AND NOT "intervention"."picked_up" AND "intervention"."technician_id" IS NULL AND "intervention"."technician_price" IS NULL));--> statement-breakpoint
-- Il laboratorio non ha orari.
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_lab_times_check" CHECK ("intervention"."type" <> 'lab' OR ("intervention"."start_time" IS NULL AND "intervention"."end_time" IS NULL));--> statement-breakpoint
-- Il compenso del tecnico esterno c'è solo con il tecnico.
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_technician_price_check" CHECK ("intervention"."technician_price" IS NULL OR "intervention"."technician_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_prices_check" CHECK (("intervention"."price" IS NULL OR "intervention"."price" >= 0) AND ("intervention"."technician_price" IS NULL OR "intervention"."technician_price" >= 0));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_device_id_idx" ON "intervention" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_issue_id_idx" ON "intervention" USING btree ("issue_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_technician_id_idx" ON "intervention" USING btree ("technician_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_problem_trgm_idx" ON "intervention" USING gin ("problem" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_note_trgm_idx" ON "intervention" USING gin ("note" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_password_trgm_idx" ON "intervention" USING gin ("password" gin_trgm_ops);
