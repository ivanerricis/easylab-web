-- Card 95: il pacchetto di assistenza personalizzato, una tantum: sta solo su questo contratto e
-- non ha un nome (si chiama sempre "Personalizzato"). Con `package = 'custom'` priorita',
-- tipologia e interventi coperti non vengono dal listino ma li sceglie l'utente, e stanno qui;
-- ore (NULL = illimitate) e prezzo restano nelle colonne di sempre, la durata in
-- `contract.term_months` (libera, mentre i pacchetti del listino durano 12 mesi).
--
-- Colonne nuove tutte NULL: le righe esistenti sono pacchetti del listino e rispettano gia' il
-- CHECK `assistance_custom_check`, che vuole i dati personalizzati se e solo se il pacchetto e'
-- `custom` (la tipologia e' facoltativa). Nessun riempimento.
ALTER TABLE "assistance" ADD COLUMN "custom_priority" integer;--> statement-breakpoint
ALTER TABLE "assistance" ADD COLUMN "custom_typology" varchar(500);--> statement-breakpoint
ALTER TABLE "assistance" ADD COLUMN "custom_covered_types" varchar(20)[];--> statement-breakpoint
ALTER TABLE "assistance" DROP CONSTRAINT "assistance_package_check";--> statement-breakpoint
ALTER TABLE "assistance" ADD CONSTRAINT "assistance_package_check" CHECK ("assistance"."package" IN ('remote_20', 'remote_40', 'ready_20', 'ready_40', 'ready_60', 'support_base', 'support_plus', 'firewall', 'custom'));--> statement-breakpoint
ALTER TABLE "assistance" ADD CONSTRAINT "assistance_custom_check" CHECK (("assistance"."package" = 'custom' AND "assistance"."custom_priority" IS NOT NULL AND "assistance"."custom_covered_types" IS NOT NULL
                AND "assistance"."custom_priority" BETWEEN 1 AND 4
                AND cardinality("assistance"."custom_covered_types") > 0
                AND "assistance"."custom_covered_types" <@ ARRAY['remote', 'customer_site', 'lab']::varchar[])
            OR ("assistance"."package" <> 'custom' AND "assistance"."custom_priority" IS NULL
                AND "assistance"."custom_typology" IS NULL AND "assistance"."custom_covered_types" IS NULL));
