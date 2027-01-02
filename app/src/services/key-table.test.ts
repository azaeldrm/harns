import desktop from "../../../harns-layout/layouts/harns/layouts/harns.keys.json";
import { KEY_TABLE, type Key } from "./key-table";

/** What a chord does while these are taken, as the native module looks it up. */
const does = (chord: string, ...taking: string[]) => KEY_TABLE.find((b) => b.chord === chord && ("needs" in b ? b.needs : []).every((n: string) => taking.includes(n)))?.key;

describe("the shortcuts", () => {
  it.each([
    ["Enter sends from the box", "enter", ["box"], "enter"],
    ["Enter while recording", "enter", ["box", "recording", "voice"], "saidSend"],
    ["Shift+Enter while recording", "shift-enter", ["box", "recording"], "saidKeep"],
    ["Shift+Enter otherwise is the box's own new line", "shift-enter", ["box"], undefined],
    ["Enter in the open menu", "enter", ["box", "menu"], "menuEnter"],
    ["Up in the open menu", "up", ["box", "menu"], "menuUp"],
    ["Tab in the open menu", "tab", ["box", "menu"], "menuPick"],
    ["Tab otherwise", "tab", ["box"], undefined],
    ["Up in the text is the box's own", "up", ["box", "scroll", "agents"], undefined],
    ["Enter on a question", "enter", ["box", "question"], "questionPick"],
    ["Down on a question", "down", ["box", "question"], "questionDown"],
    ["Alt+Up with no agents on screen", "alt-up", [], undefined],
    ["Ctrl+B on a phone", "ctrl-b", ["agents", "scroll"], undefined],
    ["Esc always", "escape", [], "escape"],
  ] as [string, string, string[], Key | undefined][])("%s", (_name, chord, taking, key) => { expect(does(chord, ...taking)).toBe(key); });

  it("only a tap of the right Ctrl dictates, on no chord", () => {
    expect(KEY_TABLE.filter((b) => b.key === "voice").map((b) => b.chord)).toEqual(["right-ctrl"]);
    expect(does("alt-space", "voice", "box")).toBeUndefined();
  });

  it("a chord is written as native writes it", () => {
    for (const { chord } of KEY_TABLE) expect(chord).toMatch(/^(ctrl-)?(alt-)?(shift-)?([a-z]|enter|escape|tab|space|up|down|left|right)$|^right-ctrl$/);
  });

  it("has the desktop layout's keys, on the same chords", () => {
    const mine: Record<string, string> = Object.fromEntries(KEY_TABLE.map((b) => [b.chord, b.key]));
    const skipped = ["ctrl-alt-b", "ctrl-shift-a"]; // desktop-only layout chords (right pane toggle and live agent search)
    for (const chord of Object.keys(desktop)) expect([chord, mine[chord] !== undefined]).toEqual([chord, !skipped.includes(chord)]);
  });

  it("leaves a focused terminal every key but those that leave it", () => {
    expect(KEY_TABLE.filter((b) => "terminal" in b).map((b) => b.key)).toEqual(["chat", "terminal", "agentUp", "agentDown", "machineUp", "machineDown", "subUp", "subDown"]);
  });
});
