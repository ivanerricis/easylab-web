import { describe, expect, it } from "vitest";
import { formatDeviceLine } from "./customerDeviceLabels";

describe("formatDeviceLine", () => {
    it("scrive nome, tipo e seriale", () => {
        expect(formatDeviceLine({ name: "NAS", type: "server", serialNumber: "SN-1" })).toBe("NAS – Server – S/N SN-1");
    });

    it("senza seriale non scrive «S/N»", () => {
        expect(formatDeviceLine({ name: "NAS", type: "server", serialNumber: null })).toBe("NAS – Server");
    });
});
