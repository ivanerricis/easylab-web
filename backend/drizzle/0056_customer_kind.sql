-- Il cliente è un privato (come finora) oppure un'azienda: l'azienda ha una ragione sociale e UN
-- solo referente, che sta nelle colonne nome, cognome e telefono già esistenti. Così ogni punto
-- che usa il telefono o il nome della persona resta valido. I clienti di oggi sono tutti privati.
-- La ragione sociale c'è se e solo se il cliente è un'azienda: il CHECK lo impone al database, e
-- una riga già esistente lo rispetta perché nasce privata con ragione sociale vuota.
ALTER TABLE "customer" ADD COLUMN IF NOT EXISTS "kind" varchar(20) DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "customer" ADD COLUMN IF NOT EXISTS "company_name" varchar(255);--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_kind_check" CHECK ("customer"."kind" IN ('private', 'company'));--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_company_name_check" CHECK (("customer"."kind" = 'company') = ("customer"."company_name" IS NOT NULL AND btrim("customer"."company_name") <> ''));--> statement-breakpoint
-- La ricerca clienti cerca anche nella ragione sociale, con e senza accenti (vedi 0034).
CREATE INDEX IF NOT EXISTS "customer_company_name_trgm_idx" ON "customer" USING gin ("company_name" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "customer_company_name_unaccent_trgm_idx" ON "customer" USING gin (immutable_unaccent("company_name") gin_trgm_ops);
