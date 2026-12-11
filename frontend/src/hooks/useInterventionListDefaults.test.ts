import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { preferencesHydratedEvent } from "@/lib/preferencesSync";
import { parseContractListDefaults } from "./useContractListDefaults";
import {
    interventionListDefaultsKey,
    parseInterventionListDefaults,
    useInterventionListDefaults,
} from "./useInterventionListDefaults";

beforeEach(() => {
    localStorage.clear();
});

describe("parseInterventionListDefaults", () => {
    it("senza valore salvato non c'è nessun predefinito", () => {
        expect(parseInterventionListDefaults(null)).toEqual({});
    });

    it("legge i quattro campi validi", () => {
        const raw = JSON.stringify({ status: "open", type: "lab", sort: "customer:asc", mine: true });

        expect(parseInterventionListDefaults(raw)).toEqual({
            status: "open",
            type: "lab",
            sort: "customer:asc",
            mine: true,
        });
    });

    it("ignora i campi con un valore sconosciuto e tiene gli altri", () => {
        const raw = JSON.stringify({ status: "boh", type: 3, sort: "x:y", mine: "si", extra: 1 });

        expect(parseInterventionListDefaults(raw)).toEqual({});
        expect(parseInterventionListDefaults(JSON.stringify({ status: "boh", type: "remote" }))).toEqual({
            type: "remote",
        });
    });

    it("un JSON rotto o di forma diversa vale nessun predefinito", () => {
        expect(parseInterventionListDefaults("{non json")).toEqual({});
        expect(parseInterventionListDefaults("[1,2]")).toEqual({});
        expect(parseInterventionListDefaults("42")).toEqual({});
        expect(parseInterventionListDefaults("null")).toEqual({});
    });
});

describe("useInterventionListDefaults", () => {
    it("parte da quanto salvato e salva le modifiche subito", () => {
        localStorage.setItem(interventionListDefaultsKey, JSON.stringify({ status: "paid" }));
        const { result } = renderHook(() => useInterventionListDefaults());

        expect(result.current.defaults).toEqual({ status: "paid" });

        act(() => result.current.setDefaults({ status: "paid", mine: true }));

        expect(result.current.defaults).toEqual({ status: "paid", mine: true });
        expect(JSON.parse(localStorage.getItem(interventionListDefaultsKey) ?? "")).toEqual({
            status: "paid",
            mine: true,
        });
    });

    it("senza campi toglie la chiave, e scarta i valori non validi prima di scrivere", () => {
        const { result } = renderHook(() => useInterventionListDefaults());

        act(() => result.current.setDefaults({ type: "lab", status: undefined }));
        expect(localStorage.getItem(interventionListDefaultsKey)).toBe('{"type":"lab"}');

        act(() => result.current.setDefaults({}));
        expect(localStorage.getItem(interventionListDefaultsKey)).toBeNull();
        expect(result.current.defaults).toEqual({});
    });

    it("si riallinea quando arrivano le preferenze del server", () => {
        const { result } = renderHook(() => useInterventionListDefaults());
        expect(result.current.defaults).toEqual({});

        localStorage.setItem(interventionListDefaultsKey, JSON.stringify({ sort: "createdAt:asc" }));
        act(() => {
            window.dispatchEvent(new Event(preferencesHydratedEvent));
        });

        expect(result.current.defaults).toEqual({ sort: "createdAt:asc" });
    });
});

describe("parseContractListDefaults", () => {
    it("legge i campi validi e scarta il resto", () => {
        expect(
            parseContractListDefaults(JSON.stringify({ type: "rental", status: "expired", sort: "endDate:asc" }))
        ).toEqual({ type: "rental", status: "expired", sort: "endDate:asc" });
        expect(parseContractListDefaults(JSON.stringify({ type: "x", status: 1, sort: "nope" }))).toEqual({});
        expect(parseContractListDefaults("{rotto")).toEqual({});
        expect(parseContractListDefaults(null)).toEqual({});
    });
});
