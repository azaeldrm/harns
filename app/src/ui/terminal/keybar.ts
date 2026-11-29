/** The key bar above the keyboard: the keys a phone keyboard lacks, as the bytes a terminal expects (xterm). */
export const KEYBAR = ["esc", "tab", "ctrl", "alt", "↑", "↓", "←", "→", "/", "|", "~"] as const;
export type BarKey = (typeof KEYBAR)[number];

const SEQ: Partial<Record<BarKey, string>> = {
  esc: "\x1b", tab: "\t", "↑": "\x1b[A", "↓": "\x1b[B", "→": "\x1b[C", "←": "\x1b[D", "/": "/", "|": "|", "~": "~",
};
/** Ctrl and Alt are sticky: they apply to the next key (from the bar or the keyboard), then release. */
export const STICKY: ReadonlySet<BarKey> = new Set(["ctrl", "alt"]);

export type Modifiers = { ctrl: boolean; alt: boolean };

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
  return withModifiers(SEQ[key] ?? key, m);
}
