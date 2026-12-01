import { describe, expect, it } from "vitest";
import { getInterventionsExportUrl } from "./interventions";

describe("getInterventionsExportUrl", () => {
    it("inoltra billing, così dalla vista Da fatturare si esportano solo quelle righe", () => {
        expect(getInterventionsExportUrl({ billing: "to_invoice" })).toContain("billing=to_invoice");
        expect(getInterventionsExportUrl()).not.toContain("billing");
    });
});
