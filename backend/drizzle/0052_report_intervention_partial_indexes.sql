-- Due indici parziali per le letture piu' frequenti che oggi scorrono tutta la tabella:
-- la lista dei report aperta sugli aperti (piu' recenti in cima) con il suo conteggio, e la card
-- "Da fatturare" con il filtro `billing=to_invoice` degli interventi. Restano piccoli perché
-- contengono solo le righe aperte o da fatturare.
CREATE INDEX IF NOT EXISTS "report_open_created_at_idx" ON "report" USING btree ("created_at" DESC NULLS FIRST) WHERE NOT "report"."closed";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_to_invoice_idx" ON "intervention" USING btree ("id") WHERE "intervention"."paid" AND "intervention"."to_invoice" AND NOT "intervention"."invoiced";
