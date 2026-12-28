import { describe, expect, it } from "vitest";
import { createImmutableCache } from "./immutableCache.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("createImmutableCache", () => {
  it("loads a key once and serves later calls from memory", async () => {
    const cache = createImmutableCache<string>(10);
    let loads = 0;
    const load = async () => (++loads, "value");
    expect(await cache.get("k", load)).toBe("value");
    expect(await cache.get("k", load)).toBe("value");
    expect(loads).toBe(1);
  });

  it("shares ONE load between simultaneous callers (no cache stampede)", async () => {
    const cache = createImmutableCache<string>(10);
    let loads = 0;
    const load = async () => {
      loads++;
      await tick();
      return "slow value";
    };
    const results = await Promise.all(Array.from({ length: 50 }, () => cache.get("k", load)));
    expect(new Set(results)).toEqual(new Set(["slow value"]));
    expect(loads).toBe(1);
  });

  it("does not remember a failed load: the next call tries again", async () => {
    const cache = createImmutableCache<string>(10);
    let attempts = 0;
    const flaky = async () => {
      if (++attempts === 1) throw new Error("storage hiccup");
      return "ok";
    };
    await expect(cache.get("k", flaky)).rejects.toThrow("storage hiccup");
    expect(await cache.get("k", flaky)).toBe("ok");
    expect(attempts).toBe(2);
  });

  it("evicts the oldest entry when full, so memory stays bounded", async () => {
    const cache = createImmutableCache<string>(3);
    for (const key of ["a", "b", "c", "d"]) await cache.get(key, async () => key);
    expect(cache.size).toBe(3);
    let reloaded = false;
    await cache.get("a", async () => ((reloaded = true), "a")); // "a" was evicted
    expect(reloaded).toBe(true);
  });
});
