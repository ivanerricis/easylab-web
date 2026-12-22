-- Ricerca globale per nome di file, in tutti i clienti. L'indice unico di 0073 copre
-- `lower(file_name)` solo dentro un cliente e una cartella; per un "contiene" su tutti i clienti
-- serve un trigram, sulla stessa espressione `immutable_unaccent` della ricerca clienti (0034),
-- cosi' "fattura" trova anche "Fàttura". Parziale come le query: i file eliminati non si cercano.
CREATE INDEX IF NOT EXISTS "customer_file_name_unaccent_trgm_idx" ON "customer_file" USING gin (immutable_unaccent("file_name") gin_trgm_ops) WHERE "customer_file"."deleted_at" IS NULL;
