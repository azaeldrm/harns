import {
  DEFAULT_KEYBAR,
  KEYBAR_CATALOG,
  STICKY,
  barKey,
  cleanKeyBar,
  isDefaultKeyBar,
  keyLabel,
  keyName,
  withModifiers,
  type BarKey,
} from "./keybar";

const none = { ctrl: false, alt: false };
const ctrl = { ctrl: true, alt: false };
const alt = { ctrl: false, alt: true };
const both = { ctrl: true, alt: true };

const EXPECTED_BYTES: Record<Exclude<BarKey, "ctrl" | "alt">, string> = {
  esc: "\x1b",
  tab: "\t",
  "↑": "\x1b[A",
  "↓": "\x1b[B",
  "←": "\x1b[D",
  "→": "\x1b[C",
  enter: "\r",
  "/": "/",
  "|": "|",
  "~": "~",
  "shift+tab": "\x1b[Z",
  home: "\x1b[H",
  end: "\x1b[F",
  pgup: "\x1b[5~",
  pgdn: "\x1b[6~",
  del: "\x1b[3~",
  bksp: "\x7f",
  "-": "-",
  _: "_",
  "\\": "\\",
  ":": ":",
};

describe("key bar", () => {
  it("defaults to the original keys with enter right after the arrows", () => {
    expect(DEFAULT_KEYBAR).toEqual(["esc", "↑", "↓", "←", "→", "enter", "ctrl", "alt", "tab", "/", "|", "~"]);
    expect(isDefaultKeyBar(DEFAULT_KEYBAR)).toBe(true);
    expect(isDefaultKeyBar([...DEFAULT_KEYBAR].reverse())).toBe(false);
    expect(isDefaultKeyBar(DEFAULT_KEYBAR.slice(0, -1))).toBe(false);
  });

  it("maps every catalog key to its xterm bytes with and without sticky ctrl/alt", () => {
    expect(KEYBAR_CATALOG.map((k) => k.id).sort()).toEqual(
      ["ctrl", "alt", ...Object.keys(EXPECTED_BYTES)].sort(),
    );
    for (const spec of KEYBAR_CATALOG) {
      expect(keyLabel(spec.id).length).toBeGreaterThan(0);
      expect(keyName(spec.id).length).toBeGreaterThan(0);
      if (STICKY.has(spec.id)) {
        expect(barKey(spec.id, none)).toBeNull();
        expect(barKey(spec.id, ctrl)).toBeNull();
        expect(barKey(spec.id, alt)).toBeNull();
        expect(barKey(spec.id, both)).toBeNull();
      } else {
        const expected = EXPECTED_BYTES[spec.id as Exclude<BarKey, "ctrl" | "alt">];
        expect(barKey(spec.id, none)).toBe(expected);
        expect(barKey(spec.id, ctrl)).toBe(withModifiers(expected, ctrl));
        expect(barKey(spec.id, alt)).toBe("\x1b" + expected);
        expect(barKey(spec.id, both)).toBe("\x1b" + withModifiers(expected, ctrl));
      }
    }
    expect(barKey("enter", none)).toBe("\r");
    expect(barKey("enter", alt)).toBe("\x1b\r");
    expect(barKey("shift+tab", none)).toBe("\x1b[Z");
    expect(barKey("bksp", none)).toBe("\x7f");
    expect(barKey("del", none)).toBe("\x1b[3~");
  });

  it("sticky ctrl turns the next letter into its control code (ctrl+c)", () => {
    expect(withModifiers("c", ctrl)).toBe("\x03");
    expect(withModifiers("C", ctrl)).toBe("\x03");
    expect(withModifiers(" ", ctrl)).toBe("\x00");
    expect(withModifiers("[", ctrl)).toBe("\x1b");
  });

  it("sticky alt prefixes ESC (alt+b)", () => {
    expect(withModifiers("b", alt)).toBe("\x1bb");
  });

  it("sanitises saved key lists and falls back to the default when invalid or empty", () => {
    expect(cleanKeyBar(undefined)).toEqual(DEFAULT_KEYBAR);
    expect(cleanKeyBar(null)).toEqual(DEFAULT_KEYBAR);
    expect(cleanKeyBar("enter")).toEqual(DEFAULT_KEYBAR);
    expect(cleanKeyBar(42)).toEqual(DEFAULT_KEYBAR);
    expect(cleanKeyBar({})).toEqual(DEFAULT_KEYBAR);
    expect(cleanKeyBar([])).toEqual(DEFAULT_KEYBAR);
    expect(cleanKeyBar(["bogus", "nope", 7])).toEqual(DEFAULT_KEYBAR);
    expect(cleanKeyBar(["enter", "esc", "enter", "bogus", "shift+tab", "bksp", "esc"])).toEqual([
      "enter", "esc", "shift+tab", "bksp",
    ]);
    const copy = cleanKeyBar(undefined);
    copy.push("home");
    expect(DEFAULT_KEYBAR).not.toContain("home");
  });
});
