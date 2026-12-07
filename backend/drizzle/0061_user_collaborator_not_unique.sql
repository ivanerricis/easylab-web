-- Lo stesso collaboratore può essere collegato a più account (es. un tecnico che usa due
-- account, o più persone che lavorano sotto lo stesso collaboratore). Ogni account resta con
-- al più un collaboratore: cade solo il vincolo UNIQUE, la colonna e la FK restano.
-- Un indice semplice prende il posto di quello che il vincolo creava da sé, per il join e per
-- il SET NULL quando un collaboratore viene eliminato.
ALTER TABLE "user" DROP CONSTRAINT "user_collaborator_id_unique";--> statement-breakpoint
CREATE INDEX "user_collaborator_id_idx" ON "user" USING btree ("collaborator_id");
