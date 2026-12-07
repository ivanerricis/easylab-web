-- Gli avvisi di fatturazione dei noleggi: una riga per contratto e scadenza (fine di un periodo
-- di fatturazione). La chiave primaria rende unico l'invio, come assistance_hours_alert.
-- Tabella nuova e vuota: nessun dato esistente da riempire.
CREATE TABLE "rental_billing_alert" (
	"contract_id" integer NOT NULL,
	"due_date" date NOT NULL,
	"notified_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "rental_billing_alert_contract_id_due_date_pk" PRIMARY KEY("contract_id","due_date")
);--> statement-breakpoint
ALTER TABLE "rental_billing_alert" ADD CONSTRAINT "rental_billing_alert_contract_id_contract_id_fk" FOREIGN KEY ("contract_id") REFERENCES "public"."contract"("id") ON DELETE cascade ON UPDATE no action;
