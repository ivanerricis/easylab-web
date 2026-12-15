-- Data di installazione dei dispositivi del cliente: facoltativa, solo giorno. Colonna nullable
-- senza default: le righe esistenti restano senza data, la migrazione non puo' fallire.
ALTER TABLE "customer_device" ADD COLUMN "install_date" date;
