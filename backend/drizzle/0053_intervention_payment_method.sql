-- Il metodo di pagamento anche per gli interventi, come nei report: contanti o carta. Fino a qui
-- c'era solo `paid`, che per il laboratorio voleva dire "pagato in contanti": tutti i pagati
-- diventano `cash`, e chi li aveva incassati con la carta li corregge a mano.
ALTER TABLE "intervention" ADD COLUMN IF NOT EXISTS "payment_method" varchar(20) DEFAULT 'non_paid' NOT NULL;--> statement-breakpoint
UPDATE "intervention" SET "payment_method" = 'cash' WHERE "paid" AND "payment_method" = 'non_paid';--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_payment_method_check" CHECK ("intervention"."payment_method" IN ('non_paid', 'cash', 'card'));--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_paid_method_check" CHECK ("intervention"."paid" = ("intervention"."payment_method" <> 'non_paid'));--> statement-breakpoint
-- Pagato sul posto e da fatturare sono i due modi di chiudere un intervento, non due passi. In
-- produzione, controllato il 2026-12-02, nessuna riga li aveva entrambi; ma fino all'aggiornamento il
-- modulo vecchio lo permette ancora, e un CHECK violato fermerebbe l'avvio del server. Una riga così
-- si sistema come fa l'app: vale la fattura, il pagamento torna "non pagato".
UPDATE "intervention" SET "paid" = false, "payment_method" = 'non_paid' WHERE "paid" AND "to_invoice";--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_paid_or_invoice_check" CHECK (NOT ("intervention"."paid" AND "intervention"."to_invoice"));--> statement-breakpoint
-- La card "Da fatturare" non chiede più che l'intervento sia pagato: pagato e da fatturare sono i
-- due modi di chiuderlo, e chi si fattura paga dopo. Esclude i programmati, che la tabella mostra
-- rossi, così card ed elenco contano le stesse righe gialle.
DROP INDEX IF EXISTS "intervention_to_invoice_idx";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "intervention_to_invoice_idx" ON "intervention" USING btree ("id") WHERE "intervention"."to_invoice" AND NOT "intervention"."invoiced" AND "intervention"."status" <> 'scheduled';
