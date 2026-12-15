-- Tre categorie in piu' per i dispositivi del cliente: notebook, NAS e stampante. Il tipo e' un
-- varchar con CHECK: si riscrive il vincolo con l'elenco completo. Le righe esistenti hanno tutte
-- un tipo gia' ammesso, quindi il nuovo vincolo non puo' fallire.
ALTER TABLE "customer_device" DROP CONSTRAINT "customer_device_type_check";--> statement-breakpoint
ALTER TABLE "customer_device" ADD CONSTRAINT "customer_device_type_check" CHECK ("customer_device"."type" IN ('pc_desktop', 'notebook', 'server', 'nas', 'printer', 'copier', 'firewall', 'cash_register'));
