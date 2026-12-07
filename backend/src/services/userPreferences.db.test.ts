import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../db";
import { collaboratorTable, userTable } from "../db/schema";
import { insertCollaborator, insertSession, insertUser } from "../test/db/fixtures";
import { getSessionUser, listUsers, setUserCollaborator } from "./authManager";
import { maxPreferencesTotalBytes } from "./preferenceKeys";
import { getUserPreferences, patchUserPreferences } from "./userPreferences";

/**
 * Migrazione 0060: il collegamento account-collaboratore (UNIQUE, SET NULL) e le preferenze
 * (jsonb). I test con il database finto non vedono né i vincoli né il blocco `FOR UPDATE`.
 */
describe("collegamento account-collaboratore: con un database vero", () => {
    it("parte vuoto: un utente nuovo non ha collaboratore e ha preferenze '{}'", async () => {
        const user = await insertUser();

        expect(user.collaboratorId).toBeNull();
        expect(user.preferences).toEqual({});
    });

    it("collega e scollega, e lo riporta nell'elenco utenti", async () => {
        const user = await insertUser();
        const collaborator = await insertCollaborator();

        const linked = await setUserCollaborator(user.id, collaborator.id);
        const listed = (await listUsers()).find((item) => item.id === user.id);

        expect(linked.collaboratorId).toBe(collaborator.id);
        expect(listed?.collaboratorId).toBe(collaborator.id);

        const unlinked = await setUserCollaborator(user.id, null);
        expect(unlinked.collaboratorId).toBeNull();
    });

    it("lo stesso collaboratore si collega a più utenti", async () => {
        const first = await insertUser();
        const second = await insertUser();
        const collaborator = await insertCollaborator();

        await setUserCollaborator(first.id, collaborator.id);

        await expect(setUserCollaborator(second.id, collaborator.id)).resolves.toMatchObject({
            collaboratorId: collaborator.id,
        });
        const listed = (await listUsers()).filter((user) => user.collaboratorId === collaborator.id);
        expect(listed.map((user) => user.id).sort()).toEqual([first.id, second.id].sort());
    });

    it("ricollegare lo stesso utente allo stesso collaboratore non è un conflitto", async () => {
        const user = await insertUser();
        const collaborator = await insertCollaborator();

        await setUserCollaborator(user.id, collaborator.id);

        await expect(setUserCollaborator(user.id, collaborator.id)).resolves.toMatchObject({
            collaboratorId: collaborator.id,
        });
    });

    it("un collaboratore inesistente è respinto dalla chiave esterna", async () => {
        const user = await insertUser();

        await expect(setUserCollaborator(user.id, 999_999)).rejects.toMatchObject({
            cause: { code: "23503", constraint: "user_collaborator_id_collaborator_id_fk" },
        });
    });

    it("un utente inesistente risponde 404", async () => {
        const collaborator = await insertCollaborator();

        await expect(setUserCollaborator(999_999, collaborator.id)).rejects.toMatchObject({ statusCode: 404 });
    });

    it("eliminando il collaboratore il collegamento si scioglie (SET NULL) e l'utente resta", async () => {
        const user = await insertUser();
        const collaborator = await insertCollaborator();
        await setUserCollaborator(user.id, collaborator.id);

        await db.delete(collaboratorTable).where(eq(collaboratorTable.id, collaborator.id));

        const [row] = await db.select().from(userTable).where(eq(userTable.id, user.id));
        expect(row).toBeDefined();
        expect(row.collaboratorId).toBeNull();
    });

    it("la sessione riporta il collaboratore collegato, e null se non lo è", async () => {
        const collaborator = await insertCollaborator();
        const linked = await insertUser();
        const notLinked = await insertUser();
        await setUserCollaborator(linked.id, collaborator.id);

        const tokenOf = (userId: number) => `token-${userId}`;
        const hashOf = (token: string) => crypto.createHash("sha256").update(token).digest("hex");
        await insertSession({ userId: linked.id, tokenHash: hashOf(tokenOf(linked.id)) });
        await insertSession({ userId: notLinked.id, tokenHash: hashOf(tokenOf(notLinked.id)) });

        expect((await getSessionUser(tokenOf(linked.id)))?.collaboratorId).toBe(collaborator.id);
        expect((await getSessionUser(tokenOf(notLinked.id)))?.collaboratorId).toBeNull();
    });
});

describe("preferenze: con un database vero", () => {
    it("parte vuota, e un utente inesistente risponde 404", async () => {
        const user = await insertUser();

        expect(await getUserPreferences(user.id)).toEqual({});
        await expect(getUserPreferences(999_999)).rejects.toMatchObject({ statusCode: 404 });
        await expect(patchUserPreferences(999_999, { set: {} })).rejects.toMatchObject({ statusCode: 404 });
    });

    it("unisce set e remove sulle chiavi già salvate", async () => {
        const user = await insertUser();

        await patchUserPreferences(user.id, { set: { "vite-ui-theme": "dark", "easylab-web-font-size": "lg" } });
        const merged = await patchUserPreferences(user.id, {
            set: { "vite-ui-theme": "light" },
            remove: ["easylab-web-font-size"],
        });

        expect(merged).toEqual({ "vite-ui-theme": "light" });
        expect(await getUserPreferences(user.id)).toEqual({ "vite-ui-theme": "light" });
    });

    it("le preferenze di un utente non toccano quelle di un altro", async () => {
        const first = await insertUser();
        const second = await insertUser();

        await patchUserPreferences(first.id, { set: { "vite-ui-theme": "dark" } });

        expect(await getUserPreferences(second.id)).toEqual({});
    });

    it("due salvataggi in parallelo non si sovrascrivono (FOR UPDATE)", async () => {
        const user = await insertUser();

        await Promise.all(
            Array.from({ length: 12 }, (_, index) =>
                patchUserPreferences(user.id, { set: { [`sidebar-group-g${index}`]: "open" } })
            )
        );

        expect(Object.keys(await getUserPreferences(user.id))).toHaveLength(12);
    });

    it("rifiuta il totale oltre 64 KB senza modificare ciò che c'era", async () => {
        const user = await insertUser();
        const big = "a".repeat(4000);

        for (let index = 0; index < 16; index += 1) {
            await patchUserPreferences(user.id, { set: { [`easylab-web-table-column-order:t${index}`]: big } });
        }

        const before = await getUserPreferences(user.id);

        await expect(
            patchUserPreferences(user.id, { set: { "easylab-web-table-column-order:extra": "a".repeat(4096) } })
        ).rejects.toMatchObject({ statusCode: 400 });

        expect(await getUserPreferences(user.id)).toEqual(before);
        expect(JSON.stringify(before).length).toBeLessThan(maxPreferencesTotalBytes);
    });
});
