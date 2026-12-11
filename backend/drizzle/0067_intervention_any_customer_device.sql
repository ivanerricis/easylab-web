-- Il dispositivo dell'intervento non dipende più dal contratto: può essere qualunque dispositivo
-- del cliente dell'intervento, con o senza contratto. Al posto della chiave verso i dispositivi
-- del contratto e del CHECK "niente dispositivo senza contratto", una chiave composta verso il
-- cliente del dispositivo. Le righe esistenti la rispettano già: il dispositivo era del contratto,
-- che è dello stesso cliente dell'intervento (intervention_customer_contract_fk) e del dispositivo
-- (contract_device_customer_device_fk). Nessun dato da riempire.
-- Il laboratorio non ha dispositivo del cliente (ha quello del catalogo): lo controlla la rotta,
-- non un CHECK, per non far fallire la migrazione su un laboratorio già collegato a uno.
ALTER TABLE "intervention" DROP CONSTRAINT "intervention_contract_device_fk";--> statement-breakpoint
ALTER TABLE "intervention" DROP CONSTRAINT "intervention_device_contract_check";--> statement-breakpoint
ALTER TABLE "intervention" ADD CONSTRAINT "intervention_customer_device_fk" FOREIGN KEY ("customer_id","customer_device_id") REFERENCES "public"."customer_device"("customer_id","id") ON DELETE no action ON UPDATE no action;
