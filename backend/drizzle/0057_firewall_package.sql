-- Arriva il pacchetto Assistenza Firewall: 150 € l'anno, senza ore incluse. Un intervento sotto
-- questo pacchetto è coperto senza limite, quindi `included_hours` diventa NULL = ore illimitate
-- (nessun conteggio contro un monte ore, nessun avviso di soglia).
--
-- Nessun CHECK lega NULL al pacchetto firewall: ore e prezzo sono uno snapshot del listino
-- (vedi 0047) e un listino futuro non deve rendere invalidi i contratti già firmati. La
-- coerenza (firewall <=> ore NULL) la fa rispettare il server, che scrive lo snapshot.
ALTER TABLE "assistance" DROP CONSTRAINT "assistance_package_check";--> statement-breakpoint
ALTER TABLE "assistance" DROP CONSTRAINT "assistance_included_hours_check";--> statement-breakpoint
ALTER TABLE "assistance" ALTER COLUMN "included_hours" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "assistance" ADD CONSTRAINT "assistance_package_check" CHECK ("assistance"."package" IN ('remote_20', 'remote_40', 'ready_20', 'ready_40', 'ready_60', 'support_base', 'support_plus', 'firewall'));--> statement-breakpoint
ALTER TABLE "assistance" ADD CONSTRAINT "assistance_included_hours_check" CHECK ("assistance"."included_hours" IS NULL OR "assistance"."included_hours" > 0);
