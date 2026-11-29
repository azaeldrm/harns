import type { Backing } from "./backing";

type Entry<T> = { v: T; at: number };

/**
 * Something the person made or chose, kept per id under one key, as harns-layout's kept.js keeps it in herdr's shared
 * state: newest last; past `limit` the oldest go; with `maxAgeMs`, entries older than that go too.
 */
export class Kept<T> {
  constructor(
    readonly key: string,
    readonly limit: number,
    private readonly backing: Backing,
    private readonly maxAgeMs?: number,
    private readonly now: () => number = Date.now,
  ) {}

  private load(): Record<string, Entry<T>> {
    const raw = this.backing.getString(this.key);
    if (!raw) return {};
    try {
      return JSON.parse(raw) as Record<string, Entry<T>>;
    } catch {
      return {};
    }
  }

  private fresh(all: Record<string, Entry<T>>): [string, Entry<T>][] {
    const cutoff = this.maxAgeMs ? this.now() - this.maxAgeMs : -Infinity;
    return Object.entries(all).filter(([, e]) => e.at >= cutoff);
  }

  /** Every kept value, oldest first. */
  all(): Record<string, T> {
    return Object.fromEntries(this.fresh(this.load()).map(([id, e]) => [id, e.v]));
  }

  get(id: string): T | undefined {
    return this.all()[id];
  }

  /** Keeps `value` for `id` as the newest, or forgets `id` for null; writes nothing when it's already kept. */
  set(id: string, value: T | null): void {
    if (!id) return;
    const all = this.load();
    if (value != null && all[id] && JSON.stringify(all[id].v) === JSON.stringify(value)) return;
    delete all[id];
    let entries = this.fresh(all);
    if (value != null) entries.push([id, { v: value, at: this.now() }]);
    if (entries.length > this.limit) entries = entries.slice(entries.length - this.limit);
    this.backing.set(this.key, JSON.stringify(Object.fromEntries(entries)));
  }
}
