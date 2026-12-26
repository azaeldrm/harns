/** A key that can sit on the terminal's key bar above the keyboard. */
export type BarKey =
  | "esc" | "tab" | "ctrl" | "alt"
  | "↑" | "↓" | "←" | "→"
  | "enter" | "/" | "|" | "~"
  | "shift+tab" | "home" | "end" | "pgup" | "pgdn" | "del" | "bksp"
  | "-" | "_" | "\\" | ":";

export type BarKeySpec = {
  id: BarKey;
  /** Short mono text shown on the key bar (sized for a 52 dp key). */
  label: string;
  /** Plain name shown in the editor and read by screen readers. */
  name: string;
  /** Bytes sent to the terminal (absent for sticky modifiers). */
  seq?: string;
  /** Sticky modifiers arm for the next key press, then release. */
  sticky?: boolean;
};

/** Every key the owner can put on the bar, in catalog order. */
export const KEYBAR_CATALOG: readonly BarKeySpec[] = [
  { id: "esc", label: "esc", name: "Escape", seq: "\x1b" },
  { id: "tab", label: "tab", name: "Tab", seq: "\t" },
  { id: "ctrl", label: "ctrl", name: "Ctrl (sticky)", sticky: true },
  { id: "alt", label: "alt", name: "Alt (sticky)", sticky: true },
  { id: "↑", label: "↑", name: "Up arrow", seq: "\x1b[A" },
  { id: "↓", label: "↓", name: "Down arrow", seq: "\x1b[B" },
  { id: "←", label: "←", name: "Left arrow", seq: "\x1b[D" },
  { id: "→", label: "→", name: "Right arrow", seq: "\x1b[C" },
  { id: "enter", label: "enter", name: "Enter", seq: "\r" },
  { id: "/", label: "/", name: "Slash", seq: "/" },
  { id: "|", label: "|", name: "Pipe", seq: "|" },
  { id: "~", label: "~", name: "Tilde", seq: "~" },
  { id: "shift+tab", label: "⇧tab", name: "Shift+Tab", seq: "\x1b[Z" },
  { id: "home", label: "home", name: "Home", seq: "\x1b[H" },
  { id: "end", label: "end", name: "End", seq: "\x1b[F" },
  { id: "pgup", label: "pgup", name: "Page Up", seq: "\x1b[5~" },
  { id: "pgdn", label: "pgdn", name: "Page Down", seq: "\x1b[6~" },
  { id: "del", label: "del", name: "Delete", seq: "\x1b[3~" },
  { id: "bksp", label: "bksp", name: "Backspace", seq: "\x7f" },
  { id: "-", label: "-", name: "Minus", seq: "-" },
  { id: "_", label: "_", name: "Underscore", seq: "_" },
  { id: "\\", label: "\\", name: "Backslash", seq: "\\" },
  { id: ":", label: ":", name: "Colon", seq: ":" },
];

/** The default key bar above the keyboard: the keys a phone keyboard lacks, Escape, the arrows and Enter first, then the modifiers and the rest. */
export const DEFAULT_KEYBAR: readonly BarKey[] = ["esc", "↑", "↓", "←", "→", "enter", "ctrl", "alt", "tab", "/", "|", "~"];

const BY_ID: ReadonlyMap<string, BarKeySpec> = new Map(KEYBAR_CATALOG.map((k) => [k.id, k]));

/** Ctrl and Alt are sticky: they apply to the next key (from the bar or the keyboard), then release. */
export const STICKY: ReadonlySet<BarKey> = new Set(KEYBAR_CATALOG.filter((k) => k.sticky).map((k) => k.id));

export type Modifiers = { ctrl: boolean; alt: boolean };

/** Display text for a key on the bar. */
export function keyLabel(key: BarKey): string {
  return BY_ID.get(key)?.label ?? key;
}

/** Human-readable name for a key in the editor. */
export function keyName(key: BarKey): string {
  return BY_ID.get(key)?.name ?? key;
}

/** Sanitises a saved or patched key bar: drops unknown ids and duplicates, falling back to the default when invalid or empty. */
export function cleanKeyBar(value: unknown): BarKey[] {
  if (!Array.isArray(value)) return [...DEFAULT_KEYBAR];
  const seen = new Set<BarKey>();
  const out: BarKey[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const spec = BY_ID.get(item);
    if (!spec || seen.has(spec.id)) continue;
    seen.add(spec.id);
    out.push(spec.id);
  }
  return out.length > 0 ? out : [...DEFAULT_KEYBAR];
}

/** True when a key list matches the default bar in both membership and order. */
export function isDefaultKeyBar(keys: readonly string[]): boolean {
  if (keys.length !== DEFAULT_KEYBAR.length) return false;
  return DEFAULT_KEYBAR.every((id, i) => keys[i] === id);
}

/** What one key sends with the sticky modifiers held: ctrl+letter is its control code, alt prefixes ESC. */
export function withModifiers(text: string, m: Modifiers): string {
  let out = text;
  if (m.ctrl && out.length === 1) {
    const c = out.toLowerCase().charCodeAt(0);
    if (c >= 97 && c <= 122) out = String.fromCharCode(c - 96); // a..z → 0x01..0x1a
    else if (out === " ") out = "\x00";
    else if (out === "[") out = "\x1b";
  }
  if (m.alt) out = "\x1b" + out;
  return out;
}

/** The bytes a bar key sends (null for a modifier, which only arms). */
export function barKey(key: BarKey, m: Modifiers): string | null {
  if (STICKY.has(key)) return null;
  const spec = BY_ID.get(key);
  return withModifiers(spec?.seq ?? key, m);
}
