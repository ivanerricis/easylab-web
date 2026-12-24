import { describe, expect, it } from "vitest";
import { runExclusive } from "./exclusive";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("runExclusive", () => {
    it("esegue uno alla volta, in ordine, anche se uno fallisce", async () => {
        const events: string[] = [];
        const task =
            (name: string, fail = false) =>
            async () => {
                events.push(`${name} inizia`);
                await tick();
                events.push(`${name} finisce`);

                if (fail) {
                    throw new Error(name);
                }

                return name;
            };

        const results = await Promise.allSettled([
            runExclusive("a", task("1", true)),
            runExclusive("a", task("2")),
            runExclusive("a", task("3")),
        ]);

        expect(events).toEqual(["1 inizia", "1 finisce", "2 inizia", "2 finisce", "3 inizia", "3 finisce"]);
        expect(results.map((result) => result.status)).toEqual(["rejected", "fulfilled", "fulfilled"]);
    });

    it("chiavi diverse non si aspettano", async () => {
        let release = () => {};
        const blocked = runExclusive("a", () => new Promise<void>((resolve) => (release = resolve)));

        expect(await runExclusive("b", () => Promise.resolve("ok"))).toBe("ok");
        release();
        await blocked;
    });
});
