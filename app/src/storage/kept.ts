import type { Backing } from "./backing";

type Entry<T> = { v: T; at: number };

/**
 * Something the person made or chose, kept per id under one key, as harns-layout's kept.js keeps it in herdr's shared
 * state: newest last; past `limit` the oldest go; with `maxAgeMs`, entries older than that go too.
 */
export class Kept<T> {
  private cache: Map<string, Entry<T>> | null = null;

  constructor(
    readonly key: string,
    readonly limit: number,
    private readonly backing: Backing,
    private readonly maxAgeMs?: number,
    private readonly now: () => number = Date.now,
  ) {}

  private ensure(): Map<string, Entry<T>> {
    if (this.cache) return this.cache;
    const map = new Map<string, Entry<T>>();
    const raw = this.backing.getString(this.key);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Record<string, Entry<T>>;
        for (const [id, entry] of Object.entries(parsed)) map.set(id, entry);
      } catch {
        /* ignore corrupted storage and start fresh */
      }
    }
    this.cache = map;
    return map;
  }

  private prune(map: Map<string, Entry<T>>): void {
    if (this.maxAgeMs) {
      const cutoff = this.now() - this.maxAgeMs;
      for (const [id, e] of map) if (e.at < cutoff) map.delete(id);
    }
    while (map.size > this.limit) {
      const oldest = map.keys().next().value;
      if (oldest === undefined) break;
      map.delete(oldest);
    }
  }

  /** Every kept value, oldest first. */
  all(): Record<string, T> {
    const map = this.ensure();
    const cutoff = this.maxAgeMs ? this.now() - this.maxAgeMs : -Infinity;
    const out: Record<string, T> = {};
    for (const [id, e] of map) if (e.at >= cutoff) out[id] = e.v;
    return out;
  }

  get(id: string): T | undefined {
    const e = this.ensure().get(id);
    if (!e) return undefined;
    if (this.maxAgeMs && e.at < this.now() - this.maxAgeMs) return undefined;
    return e.v;
  }

  /** Keeps `value` for `id` as the newest, or forgets `id` for null; writes nothing when it's already kept. */
  set(id: string, value: T | null): void {
    if (!id) return;
    const map = this.ensure();
    const prev = map.get(id);
    if (value != null && prev && JSON.stringify(prev.v) === JSON.stringify(value)) return;
    if (value == null && !prev) return;
    map.delete(id);
    this.prune(map);
    if (value != null) {
      map.set(id, { v: value, at: this.now() });
      this.prune(map);
    }
    this.backing.set(this.key, JSON.stringify(Object.fromEntries(map)));
  }
}
