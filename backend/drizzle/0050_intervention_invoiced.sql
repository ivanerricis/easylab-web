-- Gli interventi in lavorazione spariscono: restano solo "programmato" e "completato".
-- Quelli già in lavorazione diventano programmati (lo stato e' il primo criterio del colore
-- della riga, quindi restano rossi come prima). Nuova spunta "fatturato", di serie no: si puo'
-- mettere solo se l'intervento e' da fatturare; gli interventi pagati e da fatturare gia'
-- presenti risultano quindi non fatturati.
UPDATE "intervention" SET "status" = 'scheduled' WHERE "status" = 'in_progress';--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT IF EXISTS "intervention_status_check";--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_status_check" CHECK ("intervention"."status" IN ('scheduled', 'completed'));--> statement-breakpoint
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "invoiced" boolean NOT NULL DEFAULT false;--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_invoiced_check" CHECK (NOT "intervention"."invoiced" OR "intervention"."to_invoice");