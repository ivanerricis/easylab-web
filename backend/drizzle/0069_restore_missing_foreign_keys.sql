-- Ricrea le chiavi esterne che alcuni database hanno perso fuori dalle migrazioni (quello di
-- sviluppo, 2026-12-11: senza `intervention_customer_id_customer_id_fk` ha lasciato eliminare due
-- clienti con i loro interventi). Solo dove mancano: dove ci sono gia', non cambia niente.
-- `NOT VALID` vincola subito le righe nuove senza ricontrollare le vecchie; la convalida si prova a
-- parte: se trova righe orfane lascia un avviso nel log invece di far fallire la migrazione (e
-- l'avvio del server). Il vincolo resta comunque attivo per tutto quello che si scrive da qui in poi.
DO $$
DECLARE
    fk record;
BEGIN
    FOR fk IN
        SELECT * FROM (VALUES
            ('intervention', 'intervention_customer_id_customer_id_fk',
                'FOREIGN KEY ("customer_id") REFERENCES "public"."customer"("id") ON DELETE no action ON UPDATE no action'),
            ('intervention', 'intervention_collaborator_id_collaborator_id_fk',
                'FOREIGN KEY ("collaborator_id") REFERENCES "public"."collaborator"("id") ON DELETE no action ON UPDATE no action'),
            ('session', 'session_user_id_user_id_fk',
                'FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action'),
            ('user_device', 'user_device_user_id_user_id_fk',
                'FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action'),
            ('user_recovery_code', 'user_recovery_code_user_id_user_id_fk',
                'FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action')
        ) AS t(table_name, constraint_name, definition)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
            WHERE conname = fk.constraint_name AND conrelid = format('%I', fk.table_name)::regclass
        ) THEN
            EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I %s NOT VALID', fk.table_name, fk.constraint_name, fk.definition);
            BEGIN
                EXECUTE format('ALTER TABLE %I VALIDATE CONSTRAINT %I', fk.table_name, fk.constraint_name);
            EXCEPTION WHEN foreign_key_violation THEN
                RAISE WARNING 'Vincolo % ricreato ma non convalidato: in % ci sono righe orfane', fk.constraint_name, fk.table_name;
            END;
        END IF;
    END LOOP;
END $$;
