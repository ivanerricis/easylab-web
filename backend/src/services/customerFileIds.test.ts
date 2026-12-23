import { describe, expect, it } from "vitest";
import { isReservedFileId, mergeRanges } from "./customerFileIds";
import { defaultState, nasDestinationKey } from "./backupState";

describe("intervalli di id prenotati", () => {
    it("unisce quelli sovrapposti o attaccati e tiene separati gli altri", () => {
        expect(
            mergeRanges([
                [30, 40],
                [1, 5],
                [6, 8],
                [35, 36],
                [38, 50],
            ])
        ).toEqual([
            [1, 8],
            [30, 50],
        ]);
    });

    it("comprende gli estremi", () => {
        expect([4, 5, 8, 9].map((id) => isReservedFileId([[5, 8]], id))).toEqual([false, true, true, false]);
    });
});

describe("nasDestinationKey", () => {
    const base = { ...defaultState, smbHost: "nas", smbShare: "backup", smbPath: "lab/file" };

    it("ignora barre, spazi e maiuscole dell'host", () => {
        expect(nasDestinationKey({ ...base, smbHost: " NAS ", smbPath: "\\lab\\file\\" })).toBe(
            nasDestinationKey(base)
        );
    });

    it("distingue cartella, condivisione, host e porta", () => {
        for (const change of [{ smbPath: "lab" }, { smbShare: "altro" }, { smbHost: "nas2" }, { smbPort: 1445 }]) {
            expect(nasDestinationKey({ ...base, ...change })).not.toBe(nasDestinationKey(base));
        }
    });
});
