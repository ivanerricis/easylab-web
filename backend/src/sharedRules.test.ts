import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";
import { isPasswordCompliant, passwordMinLength } from "./services/passwordPolicy";
import {
    isAllowedPreferenceKey,
    maxPreferenceKeyLength,
    maxPreferenceValueBytes,
    preferenceExactKeys,
    preferenceKeyPrefixes,
} from "./services/preferenceKeys";
import { defaultStatusColors, statusColorKeys, statusColorNames } from "./services/statusColors";

/**
 * Le regole scritte due volte, qui e nel frontend: nessun codice è condiviso fra i due pacchetti, e
 * senza questo test una modifica fatta da una parte sola passerebbe inosservata. L'indirizzo dei file
 * è calcolato, non scritto nell'import, perché TypeScript non li compili insieme al backend.
 */
const loadFrontend = (file: string) =>
    import(/* @vite-ignore */ pathToFileURL(path.resolve(__dirname, "../../frontend/src/lib", file)).href);

type Module = Record<string, unknown>;
let passwordPolicy: Module;
let preferenceKeys: Module;
let statusColors: Module;

beforeAll(async () => {
    [passwordPolicy, preferenceKeys, statusColors] = await Promise.all([
        loadFrontend("passwordPolicy.ts"),
        loadFrontend("preferenceKeys.ts"),
        loadFrontend("statusColors.ts"),
    ]);
});

describe("regole uguali nel backend e nel frontend", () => {
    it("password: stessa lunghezza minima e stesso giudizio su ogni esempio", () => {
        const frontendIsCompliant = passwordPolicy.isPasswordCompliant as (password: string) => boolean;
        const samples = [
            ["", false],
            ["Ab1!xy", false],
            ["Laboratorio!", false],
            ["Laboratorio1", false],
            ["Cantiere1!", true],
            ["Password1!", false],
            ["P@ssw0rd!", false],
            ["pa$$word99!", false],
            ["@dmin2026!", false],
            ["Easylab2026!", false],
            ["12345678!", false],
            ["1111-1111", false],
            ["8305-7261", true],
            ["la mia password è 7", true],
            ["passwörd1é", true],
            ["Sedia-Lampada-42", true],
        ] as const;

        expect(passwordPolicy.passwordMinLength).toBe(passwordMinLength);

        for (const [password, expected] of samples) {
            expect(isPasswordCompliant(password), `backend: ${password}`).toBe(expected);
            expect(frontendIsCompliant(password), `frontend: ${password}`).toBe(expected);
        }
    });

    it("preferenze: stesse chiavi, stessi prefissi e stessi tetti", () => {
        expect(preferenceKeys.exactKeys).toEqual([...preferenceExactKeys]);
        expect(preferenceKeys.keyPrefixes).toEqual([...preferenceKeyPrefixes]);
        expect(preferenceKeys.maxPreferenceKeyLength).toBe(maxPreferenceKeyLength);
        expect(preferenceKeys.maxPreferenceValueBytes).toBe(maxPreferenceValueBytes);

        const isSynced = preferenceKeys.isSyncedPreferenceKey as (key: string) => boolean;

        for (const key of ["", "altro", "sidebar-group-", "sidebar-group-lab", "vite-ui-theme", "x".repeat(101)]) {
            expect(isSynced(key), key).toBe(isAllowedPreferenceKey(key));
        }
    });

    it("colori di stato: stessi significati, stessi colori e stessi predefiniti", () => {
        expect(statusColors.statusKeys).toEqual([...statusColorKeys]);
        expect(statusColors.statusColorNames).toEqual([...statusColorNames]);
        expect(statusColors.defaultStatusColors).toEqual(defaultStatusColors);
    });
});
