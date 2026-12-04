-- Il referente di un'azienda può non avere un nome (basta il telefono): il nome resta obbligatorio
-- solo per il privato, che senza nome non avrebbe nessun nome da mostrare. La regola sta nel
-- database, come quella della ragione sociale (vedi 0056), perché non dipenda dal form che scrive.
-- Le righe esistenti hanno tutte un nome, quindi rispettano già il nuovo CHECK.
ALTER TABLE "customer" ALTER COLUMN "first_name" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "customer" ADD CONSTRAINT "customer_first_name_check" CHECK ("kind" = 'company' OR ("first_name" IS NOT NULL AND btrim("first_name") <> ''));
