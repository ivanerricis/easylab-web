import { describe, expect, it } from "vitest";
import { formatDeviceDetail, formatDeviceLine } from "./customerDevices";

describe("formatDeviceLine", () => {
    it("scrive nome, tipo e seriale", () => {
        expect(formatDeviceLine({ name: "NAS", type: "server", serialNumber: "SN-1" })).toBe("NAS – Server – S/N SN-1");
    });

    it("senza seriale non scrive «S/N»", () => {
        expect(formatDeviceLine({ name: "NAS", type: "server", serialNumber: null })).toBe("NAS – Server");
    });
});

describe("formatDeviceDetail", () => {
    it("mostra tipo e seriale quando il tipo dice qualcosa in più del nome", () => {
        expect(formatDeviceDetail({ name: "NAS ufficio", type: "server", serialNumber: "SN-1" })).toBe(
            "Server · S/N SN-1"
        );
    });

    it("non ripete il tipo uguale al nome, senza badare a maiuscole e spazi", () => {
        expect(formatDeviceDetail({ name: " server ", type: "server", serialNumber: "SN-1" })).toBe("S/N SN-1");
    });

    it("è vuoto se non resta niente da dire", () => {
        expect(formatDeviceDetail({ name: "Server", type: "server", serialNumber: null })).toBe("");
    });
});
