import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateRestrictKey, writeRestrictedSql } from "./restoreSql";

/**
 * Qui si verifica la trasformazione del file; che psql poi rifiuti davvero i meta-comandi in
 * modalità ristretta è stato provato con psql 16.15, quello dell'immagine (CHANGELOG del
 * 2026-09-15): a inizio riga e in coda a una query, mentre stringhe e dati dei COPY passano.
 */
let workDir: string;

beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), "restore-sql-"));
});

afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true });
});

const transform = async (dump: string, key = "chiavenostra") => {
    const source = path.join(workDir, "dump.sql");
    const target = path.join(workDir, "restore.sql");
    fs.writeFileSync(source, dump);

    await writeRestrictedSql(source, target, key);

    return fs.readFileSync(target, "utf-8");
};

// La forma che scrive pg_dump dalla 16.10: la chiave in testa dopo i commenti, e in fondo.
const pgDump = [
    "--",
    "-- PostgreSQL database dump",
    "--",
    "",
    "\\restrict K1a2b3",
    "",
    "SET statement_timeout = 0;",
    "COPY public.issue (id, description) FROM stdin;",
    "1\tSchermo \\\\rotto",
    "2\t\\restrict finta nei dati",
    "\\.",
    "",
    "--",
    "-- PostgreSQL database dump complete",
    "--",
    "",
    "\\unrestrict K1a2b3",
    "",
].join("\n");

describe("writeRestrictedSql", () => {
    it("mette in testa la propria chiave e toglie le due righe di pg_dump, lasciando intatto il resto", async () => {
        const output = await transform(pgDump);

        expect(output.split("\n")[0]).toBe("\\restrict chiavenostra");
        expect(output).not.toContain("\\restrict K1a2b3");
        expect(output).not.toContain("\\unrestrict");
        // I dati del COPY, backslash compresi, passano com'erano: anche una riga che somiglia a un
        // `\restrict`, perché sta dopo l'inizio del SQL.
        expect(output).toContain("1\tSchermo \\\\rotto\n2\t\\restrict finta nei dati\n\\.\n");
        expect(output).toContain("SET statement_timeout = 0;");
        expect(output).toContain("-- PostgreSQL database dump complete");
    });

    it("un dump di prima della 16.10, senza chiave, viene solo preceduto dalla nostra", async () => {
        const legacy = "--\n-- dump\n--\nSET client_encoding = 'UTF8';\nSELECT 1;\n";

        expect(await transform(legacy)).toBe(`\\restrict chiavenostra\n${legacy}`);
    });

    it("tiene un \\unrestrict che non è l'ultima riga: psql lo rifiuterà, e il ripristino si ferma", async () => {
        const evil = "--\n\\restrict AAAA\nSELECT 1;\n\\unrestrict AAAA\n\\! id\n";
        const output = await transform(evil);

        expect(output).toBe("\\restrict chiavenostra\n--\nSELECT 1;\n\\unrestrict AAAA\n\\! id\n");
    });

    it("non toglie un \\unrestrict con una chiave diversa da quella dell'intestazione", async () => {
        const output = await transform("\\restrict AAAA\nSELECT 1;\n\\unrestrict BBBB\n");

        expect(output).toBe("\\restrict chiavenostra\nSELECT 1;\n\\unrestrict BBBB\n");
    });

    it("non toglie un \\restrict che arriva dopo la prima istruzione", async () => {
        const output = await transform("SELECT 1;\n\\restrict AAAA\n");

        expect(output).toBe("\\restrict chiavenostra\nSELECT 1;\n\\restrict AAAA\n");
    });

    it("riconosce le righe di pg_dump anche con fine riga Windows, e lascia i `\\r` dov'erano", async () => {
        const dump = pgDump.replace(/\n/g, "\r\n");

        expect(await transform(dump)).toBe(
            "\\restrict chiavenostra\n" +
                dump.replace("\\restrict K1a2b3\r\n", "").replace("\\unrestrict K1a2b3\r\n", "")
        );
    });

    // `readline` spezzava anche su questi, e la riga di COPY arrivava a psql rotta in due.
    it("non spezza le righe su U+2028, U+2029 e `\\r` solo: esce ogni byte com'era", async () => {
        const dump = "COPY public.issue (id, description) FROM stdin;\n1\ta\u2028b\u2029c\rd è €\u0085\n\\.\n";

        await transform(dump);

        expect(fs.readFileSync(path.join(workDir, "restore.sql"))).toEqual(
            Buffer.from(`\\restrict chiavenostra\n${dump}`)
        );
    });

    // Lo stream legge a blocchi di 64 KiB: con righe lunghe e caratteri di 2, 3 e 4 byte i confini
    // cadono dentro una riga e dentro un carattere. Anche byte che non sono UTF-8 passano.
    it("ricompone righe e caratteri a cavallo dei blocchi", async () => {
        const dump = Buffer.concat([
            Buffer.from(`SELECT 1;\n${"è€😀".repeat(40_000)}\n${"x€\n".repeat(30_000)}`),
            Buffer.from([0xff, 0xfe, 0x0a]),
        ]);
        const source = path.join(workDir, "dump.sql");
        const target = path.join(workDir, "restore.sql");
        fs.writeFileSync(source, dump);

        await writeRestrictedSql(source, target, "chiavenostra");

        const expected = Buffer.concat([Buffer.from("\\restrict chiavenostra\n"), dump]);
        expect(fs.readFileSync(target).equals(expected)).toBe(true);
    });

    it("un'ultima riga senza fine riga esce senza, e l'`\\unrestrict` finale si toglie lo stesso", async () => {
        expect(await transform("SELECT 1;\nSELECT 2;")).toBe("\\restrict chiavenostra\nSELECT 1;\nSELECT 2;");
        expect(await transform("\\restrict AAAA\nSELECT 1;\n\\unrestrict AAAA")).toBe(
            "\\restrict chiavenostra\nSELECT 1;\n"
        );
    });

    // psql prende la fine del file per la fine del COPY e confermerebbe metà dei dati.
    it.each([
        ["dentro un COPY, a fine riga", pgDump.slice(0, pgDump.indexOf("2\t"))],
        ["fra due istruzioni", pgDump.slice(0, pgDump.indexOf("COPY"))],
        ["con la riga di chiusura seguita da altro SQL", `${pgDump}SELECT 1;\n`],
    ])("rifiuta un dump di pg_dump troncato %s", async (_caso, dump) => {
        await expect(transform(dump)).rejects.toMatchObject({ statusCode: 400 });
    });

    it("nei backup di prima della 0042 qualifica `unaccent` dentro `immutable_unaccent`, e nient'altro", async () => {
        const unaccentFunction = [
            "CREATE FUNCTION public.immutable_unaccent(text) RETURNS text",
            "    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE",
            "    AS $_$",
            "  SELECT unaccent('unaccent', $1)",
            "$_$;",
        ].join("\n");
        const dump = [
            "SELECT pg_catalog.set_config('search_path', '', false);",
            unaccentFunction,
            "CREATE FUNCTION public.altra(text) RETURNS text",
            "    AS $_$",
            "  SELECT unaccent('unaccent', $1)",
            "$_$;",
            "COPY public.issue (id, description) FROM stdin;",
            "1\t  SELECT unaccent('unaccent', $1)",
            "\\.",
            "",
        ].join("\n");

        const output = await transform(dump);

        expect(output).toContain(
            "    AS $_$\n  SELECT public.unaccent('public.unaccent'::regdictionary, $1)\n$_$;\nCREATE FUNCTION public.altra"
        );
        // L'altra funzione e i dati del COPY restano com'erano.
        expect(output.match(/ {2}SELECT unaccent\('unaccent', \$1\)/g)).toHaveLength(2);
    });

    it("qualifica `unaccent` anche quando pg_dump riporta il corpo sulla riga di `AS`", async () => {
        const dump = [
            "CREATE FUNCTION public.immutable_unaccent(text) RETURNS text",
            "    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE",
            "    AS $_$ SELECT unaccent('unaccent', $1) $_$;",
            "SELECT unaccent('unaccent', $1);",
            "",
        ].join("\n");

        expect(await transform(dump)).toBe(
            [
                "\\restrict chiavenostra",
                "CREATE FUNCTION public.immutable_unaccent(text) RETURNS text",
                "    LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE",
                "    AS $_$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $_$;",
                "SELECT unaccent('unaccent', $1);",
                "",
            ].join("\n")
        );
    });

    it("rifiuta una chiave che psql non accetterebbe", async () => {
        await expect(transform("SELECT 1;\n", "chiave con spazi")).rejects.toThrow("solo lettere e cifre");
    });
});

describe("generateRestrictKey", () => {
    it("genera chiavi di sole lettere e cifre, diverse a ogni chiamata", () => {
        const first = generateRestrictKey();

        expect(first).toMatch(/^[A-Za-z0-9]{64}$/);
        expect(generateRestrictKey()).not.toBe(first);
    });
});
