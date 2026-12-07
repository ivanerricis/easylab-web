DROP INDEX IF EXISTS "intervention_invoice_number_year_idx";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_invoice_number_year_idx" ON "intervention" USING btree ("invoice_number", date_part('year', "invoice_date"));
