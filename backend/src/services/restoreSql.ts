/**
 * Il dump SQL di un ripristino, preparato perché psql non esegua nient'altro che SQL.
 *
 * psql non manda al server solo SQL: interpreta anche i meta-comandi, e fra questi `\!` apre
 * una shell. Un dump preparato apposta — caricato dalla pagina Impostazioni, o fatto caricare a
 * un admin — faceva quindi eseguire comandi scelti da chi l'aveva scritto dentro il container del
 * backend, dove stanno la chiave dei segreti e la cartella dell'aggiornamento automatico.
 *
 * La difesa è quella che PostgreSQL ha introdotto per lo stesso problema (16.10, CVE-2025-8714):
 * la modalità ristretta. Dopo `\restrict <chiave>` psql rifiuta ogni meta-comando tranne
 * `\unrestrict <chiave>`, ovunque si trovi — a inizio riga come in coda a una query — mentre
 * stringhe e dati dei `COPY` restano intatti. Verificato con psql 16.15, quello dell'immagine.
 * La chiave è casuale e nasce qui, dopo il caricamento: chi ha scritto il dump non la conosce e
 * non può uscire dalla modalità.
 *
 * I dump di pg_dump dalla 16.10 in poi si chiudono già da soli fra `\restrict K` e
 * `\unrestrict K`, con una chiave loro. Quelle due righe vanno tolte, perché dentro la nostra
 * modalità ristretta il loro `\restrict` sarebbe un meta-comando rifiutato. Si toglie solo ciò
 * che ha esattamente la forma che scrive pg_dump: il `\restrict` prima di qualunque istruzione
 * (lì non possono esserci dati di un `COPY`) e l'`\unrestrict` con la stessa chiave come ultima
 * riga del file. Tutto il resto passa com'è; se il dump contiene altri meta-comandi, psql si
 * ferma e il ripristino fallisce, che è l'effetto voluto.
 *
 * Il file si spezza solo su `\n`, e le righe escono com'erano byte per byte (lettura e scrittura
 * in `latin1`, che ha un carattere per byte): `readline` spezza anche su U+2028, U+2029 e su un
 * `\r` solo, che dentro una riga di `COPY` sono dati, e il ripristino falliva. Un `\r` prima del
 * `\n` (dump fatto su Windows) resta, e si ignora solo per riconoscere le righe qui sotto. Anche
 * un'ultima riga senza `\n` esce senza: non si aggiunge niente.
 *
 * Un dump di pg_dump troncato (ha l'intestazione ma non la chiusura "dump complete") viene
 * rifiutato qui, prima di toccare il database: psql prende la fine del file per la fine di un
 * `COPY` e confermerebbe la transazione con metà dei dati.
 *
 * Un'altra sola riga cambia: il corpo di `immutable_unaccent` nei backup fatti prima della
 * migrazione 0042. Lì la funzione chiamava `unaccent` senza schema, e con il `search_path` vuoto
 * che pg_dump imposta in testa il ripristino si fermava ricreando gli indici della ricerca
 * clienti. Si riscrive solo quella chiamata, e solo dentro quella `CREATE FUNCTION`.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import { pipeline } from "node:stream/promises";
import { BackupManagerError } from "./backupError";

const dumpRestrictPattern = /^\\restrict ([A-Za-z0-9]+)$/;

/** Solo lettere e cifre: è l'unico alfabeto che psql accetta per la chiave. */
export const generateRestrictKey = () => crypto.randomBytes(32).toString("hex");

const isBlankLine = (line: string) => /^[ \t]*$/.test(line);
const isCommentOrBlankLine = (line: string) => isBlankLine(line) || line.startsWith("--");

const dumpStartLine = "-- PostgreSQL database dump";
const dumpEndLine = "-- PostgreSQL database dump complete";

/** La riga senza il suo fine riga (`\n` o `\r\n`): solo per riconoscerla, si scrive sempre intera. */
const lineText = (line: string) => line.replace(/\r?\n$|\r$/, "");

/** Le righe di un file, ognuna con il suo `\n`, in streaming: i dump arrivano a centinaia di MB. */
async function* readLines(chunks: AsyncIterable<string>) {
    // Pezzi di una riga a cavallo di più blocchi: uniti solo quando finisce, per non ricopiarla a ogni blocco.
    let pending: string[] = [];

    for await (const chunk of chunks) {
        let start = 0;

        for (let end = chunk.indexOf("\n"); end !== -1; end = chunk.indexOf("\n", start)) {
            pending.push(chunk.slice(start, end + 1));
            yield pending.join("");
            pending = [];
            start = end + 1;
        }

        if (start < chunk.length) {
            pending.push(chunk.slice(start));
        }
    }

    if (pending.length > 0) {
        yield pending.join("");
    }
}

// Come pg_dump apre `immutable_unaccent`, e la chiamata prima della 0042 e come la scrive la 0042.
// Il corpo pg_dump lo riporta com'era stato scritto: su una riga sua (la 0034) o in coda ad `AS`.
const unaccentFunctionHeader = "CREATE FUNCTION public.immutable_unaccent(text) RETURNS text";
const unqualifiedUnaccentCall = /\bSELECT unaccent\('unaccent', \$1\)/;
const qualifiedUnaccentCall = "SELECT public.unaccent('public.unaccent'::regdictionary, $1)";

export const writeRestrictedSql = async (
    sourcePath: string,
    targetPath: string,
    restrictKey: string = generateRestrictKey()
): Promise<void> => {
    if (!/^[A-Za-z0-9]+$/.test(restrictKey)) {
        throw new Error("La chiave della modalità ristretta può contenere solo lettere e cifre");
    }

    async function* restrict(chunks: AsyncIterable<string>) {
        yield `\\restrict ${restrictKey}\n`;

        let inHeader = true;
        let dumpKey: string | null = null;
        // Righe trattenute: l'`\unrestrict` finale di pg_dump e le righe vuote dopo di lui. Si
        // scrivono solo se dopo arriva altro, cioè se non era davvero la fine del file.
        let held: string[] = [];
        let inUnaccentFunction = false;
        let isPgDump = false;
        let isComplete = false;

        for await (const line of readLines(chunks)) {
            const text = lineText(line);

            if (inHeader) {
                if (isCommentOrBlankLine(text)) {
                    isPgDump ||= text === dumpStartLine;
                    yield line;
                    continue;
                }

                inHeader = false;
                const match = dumpRestrictPattern.exec(text);

                if (match) {
                    dumpKey = match[1];
                    continue;
                }
            }

            if (held.length > 0) {
                if (isBlankLine(text)) {
                    held.push(line);
                    continue;
                }

                yield* held;
                held = [];
            }

            if (dumpKey !== null && text === `\\unrestrict ${dumpKey}`) {
                held = [line];
                continue;
            }

            // La chiusura vale solo se dopo non arrivano altre istruzioni.
            if (text === dumpEndLine) {
                isComplete = true;
            } else if (!isCommentOrBlankLine(text)) {
                isComplete = false;
            }

            if (text === unaccentFunctionHeader) {
                inUnaccentFunction = true;
            }

            if (inUnaccentFunction) {
                // Il corpo finisce con `$_$;`, sulla riga della chiamata o su quella dopo.
                inUnaccentFunction = !text.includes("$_$;");
                yield line.replace(unqualifiedUnaccentCall, qualifiedUnaccentCall);
                continue;
            }

            yield line;
        }

        // Quello che resta trattenuto è l'`\unrestrict` di pg_dump in fondo al file: non si scrive.
        if (isPgDump && !isComplete) {
            throw new BackupManagerError(
                "Il dump SQL è incompleto (file troncato): il database non è stato toccato",
                400
            );
        }
    }

    await pipeline(
        fs.createReadStream(sourcePath, { encoding: "latin1" }),
        restrict,
        fs.createWriteStream(targetPath, { encoding: "latin1", mode: 0o600 })
    );
};
