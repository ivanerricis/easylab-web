import { describe, expect, it } from "vitest";
import { pageKeyOf } from "./pageKey";

describe("pageKeyOf", () => {
    it("i tab della scheda cliente sono la stessa pagina: cambiare tab non la rimonta", () => {
        expect(pageKeyOf("/clients/3")).toBe("/clients/3");
        expect(pageKeyOf("/clients/3/interventions")).toBe("/clients/3");
        expect(pageKeyOf("/clients/3/contracts")).toBe("/clients/3");
        expect(pageKeyOf("/clients/3/devices")).toBe("/clients/3");
        expect(pageKeyOf("/clients/3/files")).toBe("/clients/3");
    });

    it("pagine diverse restano diverse", () => {
        expect(pageKeyOf("/clients/4")).not.toBe(pageKeyOf("/clients/3/interventions"));
        expect(pageKeyOf("/interventions")).toBe("/interventions");
        expect(pageKeyOf("/collaborators/3/interventions")).toBe("/collaborators/3/interventions");
    });
});
