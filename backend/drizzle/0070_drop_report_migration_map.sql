-- Elimina la tabella di appoggio della 0066 (report -> interventi in laboratorio): l'elenco vecchio
-- numero -> nuovo numero dei report aperti è stato stampato e non serve più. Nessun codice dell'app
-- la leggeva.
DROP TABLE IF EXISTS "report_migration_map";
