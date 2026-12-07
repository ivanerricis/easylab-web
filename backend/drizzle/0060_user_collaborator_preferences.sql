-- Collega un account al collaboratore che è la stessa persona (per "I miei interventi" e il
-- collaboratore precompilato) e conserva le preferenze dell'interfaccia sul server.
-- collaborator_id è NULL per tutti gli utenti esistenti (nessun collegamento finché l'admin non
-- lo imposta); UNIQUE: un collaboratore corrisponde al più a un account. Se il collaboratore
-- viene eliminato il collegamento si scioglie da solo (ON DELETE SET NULL).
-- preferences ha un default, quindi le righe esistenti ricevono '{}' senza riempimento.
ALTER TABLE "user" ADD COLUMN "collaborator_id" integer;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "preferences" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_collaborator_id_collaborator_id_fk" FOREIGN KEY ("collaborator_id") REFERENCES "public"."collaborator"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user" ADD CONSTRAINT "user_collaborator_id_unique" UNIQUE("collaborator_id");
