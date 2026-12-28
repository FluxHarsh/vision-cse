/**
 * A tiny in-memory cache for values that NEVER change for a given key.
 * Test data is stored under keys that are never overwritten (decision D36), so a key always
 * means the same bytes and nothing ever needs invalidating.
 *
 * It stores the PROMISE, not the value. When 1,000 students open a problem at the same moment and
 * the cache is cold, all 1,000 requests share ONE storage read instead of making 1,000
 * (a "cache stampede"). A failed load is forgotten, so the next request tries again.
 */
export function createImmutableCache<V>(maxEntries: number) {
  const entries = new Map<string, Promise<V>>();

  return {
    get(key: string, load: () => Promise<V>): Promise<V> {
      const existing = entries.get(key);
      if (existing) return existing;

      const pending = load().catch((error: unknown) => {
        entries.delete(key);
        throw error;
      });
      entries.set(key, pending);

      if (entries.size > maxEntries) {
        const oldest = entries.keys().next().value; // Map iterates in insertion order: oldest first
        if (oldest !== undefined) entries.delete(oldest);
      }
      return pending;
    },
    get size(): number {
      return entries.size;
    },
  };
}
