-- La chiusura del report in un solo valore (`settlement`), al posto di `closed` e `to_invoice`,
-- come per gli interventi (0054): aperto (NULL), pagato, da fatturare, fatturato, non dovuto.
-- Pagamento e prezzo restano in `payment_method` e `price`; il fatturato porta numero e data della
-- fattura (condivisibili con report e interventi dello stesso cliente, 0055).
ALTER TABLE "report" ADD COLUMN IF NOT EXISTS "settlement" varchar(20);--> statement-breakpoint
ALTER TABLE "report" ADD COLUMN IF NOT EXISTS "invoice_number" varchar(30);--> statement-breakpoint
ALTER TABLE "report" ADD COLUMN IF NOT EXISTS "invoice_date" date;--> statement-breakpoint
ALTER TABLE "report" DROP CONSTRAINT IF EXISTS "report_closed_collaborator_check";--> statement-breakpoint
DROP INDEX IF EXISTS "report_open_created_at_idx";--> statement-breakpoint
-- Conversione DEFINITIVA. Chiuso e da fatturare: da fatturare (pagamento e prezzo restano, anche
-- contanti o carta). Chiuso, pagato in contanti o carta e senza fattura: pagato.
UPDATE "report" SET "settlement" = CASE
    WHEN "to_invoice" THEN 'to_invoice'
    WHEN "payment_method" IN ('cash', 'card') THEN 'paid'
END
WHERE "closed";--> statement-breakpoint
-- Decisi con i conteggi di produzione del 2026-12-10. Chiuso, non pagato e non da fatturare (86 in
-- produzione): non dovuto, prezzo 0. Aperto ma già da fatturare o pagato con un collaboratore (2 in
-- produzione, da fatturare): si chiude con la stessa regola dei chiusi. Senza collaboratore non si
-- può chiudere (vincolo qui sotto): resta aperto e perde il pagamento ma tiene il prezzo, che sui
-- report è interno e resta in ogni stato tranne non dovuto (0 in produzione).
UPDATE "report" SET "settlement" = 'not_due', "price" = 0
WHERE "closed" AND "settlement" IS NULL;--> statement-breakpoint
UPDATE "report" SET "settlement" = CASE
    WHEN "to_invoice" THEN 'to_invoice'
    ELSE 'paid'
END
WHERE NOT "closed" AND "collaborator_id" IS NOT NULL
    AND ("to_invoice" OR "payment_method" IN ('cash', 'card'));--> statement-breakpoint
UPDATE "report" SET "payment_method" = 'non_paid'
WHERE "settlement" IS NULL AND ("payment_method" <> 'non_paid' OR "to_invoice");--> statement-breakpoint
ALTER TABLE "report" DROP COLUMN IF EXISTS "closed";--> statement-breakpoint
ALTER TABLE "report" DROP COLUMN IF EXISTS "to_invoice";--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_closed_collaborator_check" CHECK ("report"."settlement" IS NULL OR "report"."collaborator_id" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_settlement_check" CHECK ("report"."settlement" IN ('paid', 'to_invoice', 'invoiced', 'not_due'));--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_settlement_payment_check" CHECK (CASE coalesce("report"."settlement", 'open')
                WHEN 'paid' THEN "report"."payment_method" IN ('cash', 'card')
                WHEN 'to_invoice' THEN true
                WHEN 'invoiced' THEN true
                ELSE "report"."payment_method" = 'non_paid'
            END);--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_not_due_price_check" CHECK ("report"."settlement" IS DISTINCT FROM 'not_due' OR "report"."price" = 0);--> statement-breakpoint
ALTER TABLE "report" ADD CONSTRAINT "report_invoice_fields_check" CHECK (("report"."settlement" IS NOT DISTINCT FROM 'invoiced') = ("report"."invoice_number" IS NOT NULL AND "report"."invoice_date" IS NOT NULL)
                AND ("report"."invoice_number" IS NULL) = ("report"."invoice_date" IS NULL));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_open_created_at_idx" ON "report" USING btree ("created_at" DESC NULLS FIRST) WHERE "report"."settlement" IS NULL;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_to_invoice_idx" ON "report" USING btree ("id") WHERE "report"."settlement" = 'to_invoice';--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "report_invoice_number_year_idx" ON "report" USING btree ("invoice_number", date_part('year', "invoice_date"));
