-- La chiusura dell'intervento in un solo valore (`settlement`), al posto di `paid`, `to_invoice` e
-- `invoiced`: aperto (NULL), pagato, da fatturare, fatturato, non dovuto, contratto. Il metodo di
-- pagamento resta in `payment_method` e ora può stare anche su un intervento da fatturare (paga con
-- carta ma vuole la fattura). Il fatturato porta numero e data della fattura.
--
-- In produzione, controllato il 2026-12-03 su 176 interventi: nessun completato non pagato, nessun
-- intervento con contratto e pagamento, nessun pagato e da fatturare insieme; l'unico aperto da
-- fatturare senza orari (#152) resta aperto per scelta. La migrazione regge comunque qualunque
-- combinazione: fino all'aggiornamento il modulo vecchio scrive ancora.
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "settlement" varchar(20);--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "invoice_number" varchar(30);--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "invoice_date" date;--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT IF EXISTS "intervention_invoiced_check";--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT IF EXISTS "intervention_paid_method_check";--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT IF EXISTS "intervention_paid_or_invoice_check";--> statement-breakpoint
DROP INDEX IF EXISTS "intervention_to_invoice_idx";--> statement-breakpoint
-- Un intervento programmato ma già pagato o da fatturare, senza contratto, è un lavoro fatto: si
-- chiude se ha quello che la rotta chiede a un intervento chiuso (descrizione e, per l'assistenza,
-- problema e orari). Gli altri restano aperti e perdono pagamento e fattura, qui sotto.
UPDATE "intervention" SET "status" = 'completed'
WHERE "status" = 'scheduled' AND "contract_id" IS NULL AND ("paid" OR "to_invoice")
  AND coalesce("description", '') <> ''
  AND ("type" = 'material_delivery'
       OR (coalesce("problem", '') <> '' AND "start_time" IS NOT NULL AND "end_time" IS NOT NULL
           AND "start_time" < "end_time"));--> statement-breakpoint
-- Un completato senza contratto né pagato né da fatturare non è ancora saldato: torna aperto.
UPDATE "intervention" SET "status" = 'scheduled'
WHERE "status" = 'completed' AND "contract_id" IS NULL AND NOT "paid" AND NOT "to_invoice";--> statement-breakpoint
-- Le chiusure. Un fatturato di prima non ha numero né data, che ora sono obbligatori: torna da
-- fatturare (in produzione non ce n'erano: `invoiced` non c'era ancora). Il prezzo non si tocca.
UPDATE "intervention" SET "settlement" = CASE
    WHEN "status" = 'scheduled' THEN NULL
    WHEN "contract_id" IS NOT NULL THEN 'contract'
    WHEN "to_invoice" THEN 'to_invoice'
    ELSE 'paid'
END;--> statement-breakpoint
UPDATE "intervention" SET "payment_method" = 'non_paid'
WHERE "settlement" IS NULL OR "settlement" IN ('not_due', 'contract');--> statement-breakpoint
ALTER TABLE "intervention" DROP COLUMN IF EXISTS "paid";--> statement-breakpoint
ALTER TABLE "intervention" DROP COLUMN IF EXISTS "to_invoice";--> statement-breakpoint
ALTER TABLE "intervention" DROP COLUMN IF EXISTS "invoiced";--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_settlement_check" CHECK ("intervention"."settlement" IN ('paid', 'to_invoice', 'invoiced', 'not_due', 'contract'));--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_settlement_status_check" CHECK (("intervention"."status" = 'scheduled') = ("intervention"."settlement" IS NULL));--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_settlement_payment_check" CHECK (CASE coalesce("intervention"."settlement", 'open')
                WHEN 'paid' THEN "intervention"."payment_method" <> 'non_paid'
                WHEN 'to_invoice' THEN true
                WHEN 'invoiced' THEN true
                ELSE "intervention"."payment_method" = 'non_paid'
            END);--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_settlement_contract_check" CHECK ("intervention"."settlement" IS NULL OR ("intervention"."settlement" = 'contract') = ("intervention"."contract_id" IS NOT NULL));--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_invoice_fields_check" CHECK (("intervention"."settlement" IS NOT DISTINCT FROM 'invoiced') = ("intervention"."invoice_number" IS NOT NULL AND "intervention"."invoice_date" IS NOT NULL)
                AND ("intervention"."invoice_number" IS NULL) = ("intervention"."invoice_date" IS NULL));--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_to_invoice_idx" ON "intervention" USING btree ("id") WHERE "intervention"."settlement" = 'to_invoice';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "intervention_invoice_number_year_idx" ON "intervention" USING btree ("invoice_number", date_part('year', "invoice_date"));
