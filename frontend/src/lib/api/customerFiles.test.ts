import { describe, expect, it } from "vitest";
import { groupIntoBatches, isEditableFileName, uploadBatchMaxBytes } from "./customerFiles";

const item = (size: number, name = `f${size}`) => ({ file: { size }, path: name });
const MB = 1024 * 1024;

describe("groupIntoBatches", () => {
    it("riempie una richiesta fino al limite di byte, poi ne apre un'altra", () => {
        const batches = groupIntoBatches([item(40 * MB), item(40 * MB), item(40 * MB)]);

        expect(batches.map((batch) => batch.length)).toEqual([2, 1]);
        expect(
            batches.every((batch) => batch.reduce((sum, entry) => sum + entry.file.size, 0) <= uploadBatchMaxBytes)
        ).toBe(true);
    });

    it("un file più grande del limite di gruppo va da solo", () => {
        const batches = groupIntoBatches([item(1 * MB), item(98 * MB), item(1 * MB)]);

        expect(batches.map((batch) => batch.map((entry) => entry.file.size / MB))).toEqual([[1], [98], [1]]);
    });

    it("rispetta anche il numero massimo di file per richiesta", () => {
        const batches = groupIntoBatches(
            Array.from({ length: 5 }, (_, index) => item(1, `f${index}`)),
            uploadBatchMaxBytes,
            2
        );

        expect(batches.map((batch) => batch.length)).toEqual([2, 2, 1]);
    });

    it("niente file, niente richieste", () => {
        expect(groupIntoBatches([])).toEqual([]);
    });
});

describe("isEditableFileName", () => {
    it.each([
        ["note.txt", true],
        ["LEGGIMI.MD", true],
        ["verbale.docx", false],
        ["txt", false],
    ])("%s → %s", (name, expected) => {
        expect(isEditableFileName(name)).toBe(expected);
    });
});
