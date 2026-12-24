import "dotenv/config";
import { defineConfig } from "drizzle-kit";

export default defineConfig({
    out: "./drizzle",
    schema: "./src/db/schema.ts",
    dialect: "postgresql",
    migrations: {
        // Lo stesso registro di `migrate.js` (i valori predefiniti del migrator): con uno diverso
        // `npm run db:migrate` riproverebbe tutte le migrazioni da capo.
        table: "__drizzle_migrations",
        schema: "drizzle",
    },
    dbCredentials: {
        url: process.env.DATABASE_URL!,
    },
});
