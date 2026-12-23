-- La riga degli avvisi al fornitore si scrive prima dell'email: con un riavvio in mezzo risultava
-- avvisato senza che fosse partito nulla. `sent_at` segna l'avviso concluso; senza, si ritenta.
ALTER TABLE "rental_billing_alert" ADD COLUMN "sent_at" timestamp;--> statement-breakpoint
ALTER TABLE "contract_invoice_reminder" ADD COLUMN "sent_at" timestamp;--> statement-breakpoint
-- Le righe esistenti sono tutte concluse: senza questo riempimento il primo avvio le rimanderebbe
-- ai fornitori veri.
UPDATE "rental_billing_alert" SET "sent_at" = "notified_at";--> statement-breakpoint
UPDATE "contract_invoice_reminder" SET "sent_at" = "created_at";
