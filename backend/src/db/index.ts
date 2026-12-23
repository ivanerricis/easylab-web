import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

// Esportato perché lo spegnimento pulito (src/index.ts) deve chiudere le connessioni
// aperte: senza `pool.end()` il processo viene terminato con query ancora in volo.
export const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    // Conta anche l'attesa di un client libero in coda (per esempio durante un ripristino).
    connectionTimeoutMillis: 30 * 1000,
    // Largo: da qui passano anche le migrazioni dopo un ripristino (backupRestore.ts).
    // pg_dump e psql hanno connessioni proprie e non ne risentono.
    statement_timeout: 5 * 60 * 1000,
});

// Senza listener, un riavvio di Postgres abbatte Node. Solo il messaggio: l'errore porta con sé
// il client, password compresa.
pool.on("error", (error) => {
    console.error(`Connessione al database persa: ${error.message}`);
});

// Il listener del pool copre solo i client fermi: quelli in uso (una transazione fra due query)
// restano scoperti. Niente log: la query successiva fallisce e lo segnala chi l'ha chiamata.
pool.on("connect", (client) => {
    client.on("error", () => {});
});

export const db = drizzle(pool);
