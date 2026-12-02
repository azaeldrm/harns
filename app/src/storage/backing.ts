/** Where kept values live: MMKV on the device, a plain map in tests. */
export interface Backing {
  getString(key: string): string | undefined;
  set(key: string, value: string): void;
  remove(key: string): void;
}

/** A backing that lasts as long as the object does (tests, and stores nothing needs to outlive). */
export function memoryBacking(): Backing & { dump(): Record<string, string> } {
  const values = new Map<string, string>();
  return {
    getString: (k) => values.get(k),
    set: (k, v) => void values.set(k, v),
    remove: (k) => void values.delete(k),
    dump: () => Object.fromEntries(values),
  };
}
