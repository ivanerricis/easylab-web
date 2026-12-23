import { describe, expect, it } from "vitest";
import { planCustomerFilesZip } from "./customerFilesZip";

const folders = [
    { id: 1, name: "Progetto", parentId: null },
    { id: 2, name: "doc", parentId: 1 },
    { id: 3, name: "Vuota", parentId: 1 },
    { id: 4, name: "Altro", parentId: null },
];
const files = [
    { id: 10, folderId: 2, fileName: "offerta.pdf" },
    { id: 11, folderId: 1, fileName: "foto.jpg" },
    { id: 12, folderId: null, fileName: "note.txt" },
    { id: 13, folderId: 4, fileName: "x.txt" },
];

describe("planCustomerFilesZip", () => {
    it("mette i file scelti alla radice e le cartelle con tutto il contenuto, anche quelle vuote", () => {
        expect(planCustomerFilesZip(folders, files, [12], [1])).toEqual({
            files: [
                { fileId: 12, path: "note.txt" },
                { fileId: 11, path: "Progetto/foto.jpg" },
                { fileId: 10, path: "Progetto/doc/offerta.pdf" },
            ],
            emptyFolders: ["Progetto/Vuota/"],
        });
    });

    it("ignora gli id che non ci sono (di un altro cliente o eliminati)", () => {
        expect(planCustomerFilesZip(folders, files, [999], [998])).toEqual({ files: [], emptyFolders: [] });
    });

    it("tiene distinti due percorsi uguali", () => {
        const twin = [...files, { id: 14, folderId: 2, fileName: "note.txt" }];
        const plan = planCustomerFilesZip(folders, twin, [12, 14], []);
        expect(plan.files.map((entry) => entry.path)).toEqual(["note.txt", "note (2).txt"]);
    });
});

describe("planCustomerFilesZip, nomi che lo ZIP rifiuta", () => {
    it("toglie due punti e barre, e tiene distinti i file che diventano uguali", () => {
        const names = ["a:b.pdf", "a_b.pdf", "a\\b.pdf", "/x.txt", ".."].map((fileName, id) => ({
            id,
            folderId: null,
            fileName,
        }));
        const plan = planCustomerFilesZip([], names, [0, 1, 2, 3, 4], []);

        expect(plan.files.map((entry) => entry.path)).toEqual(["a_b.pdf", "a_b (2).pdf", "a_b (3).pdf", "_x.txt", "_"]);
    });

    it("non fonde due cartelle che diventano uguali, né una cartella con un file", () => {
        const twins = [
            { id: 1, name: "v:1.2", parentId: null },
            { id: 2, name: "v_1.2", parentId: null },
            { id: 3, name: "c:d", parentId: null },
            { id: 4, name: "c_d", parentId: null },
            { id: 5, name: "e:f", parentId: null },
        ];
        const content = [
            { id: 10, folderId: 1, fileName: "x.txt" },
            { id: 11, folderId: 2, fileName: "x.txt" },
            { id: 12, folderId: null, fileName: "e_f" },
        ];

        expect(planCustomerFilesZip(twins, content, [12], [1, 2, 3, 4, 5])).toEqual({
            files: [
                { fileId: 12, path: "e_f" },
                { fileId: 10, path: "v_1.2/x.txt" },
                { fileId: 11, path: "v_1.2 (2)/x.txt" },
            ],
            emptyFolders: ["c_d/", "c_d (2)/", "e_f (2)/"],
        });
    });
});
