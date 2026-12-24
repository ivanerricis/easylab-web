import { afterEach, describe, expect, it, vi } from "vitest";

const { query } = vi.hoisted(() => ({ query: vi.fn() }));
vi.mock("../db", () => ({ pool: { query } }));

import { isDatabaseReachable } from "./databaseHealth";

/** L'ora passata a mano: ogni test parte oltre la durata della risposta condivisa. */
let now = 0;
const later = () => (now += 60_000);

afterEach(() => {
    vi.useRealTimers();
    query.mockReset();
});

describe("isDatabaseReachable", () => {
    it("dice se la query riesce o fallisce", async () => {
        query.mockResolvedValueOnce({});
        expect(await isDatabaseReachable(later())).toBe(true);

        query.mockRejectedValueOnce(new Error("spento"));
        expect(await isDatabaseReachable(later())).toBe(false);
    });

    it("non resta appesa a un database che non risponde", async () => {
        vi.useFakeTimers();
        query.mockReturnValueOnce(new Promise(() => {}));

        const result = isDatabaseReachable(later());
        await vi.advanceTimersByTimeAsync(3000);

        expect(await result).toBe(false);
    });

    it("le richieste vicine fanno una query sola", async () => {
        query.mockResolvedValue({});
        const at = later();

        await Promise.all([isDatabaseReachable(at), isDatabaseReachable(at + 10), isDatabaseReachable(at + 4000)]);

        expect(query).toHaveBeenCalledOnce();
    });
});
