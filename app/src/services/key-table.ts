import type { Binding } from "harns-keys";

/** The key that dictates: a tap of the right Ctrl, down and up with nothing else in between. */
export const VOICE_KEY = "right-ctrl";

/**
 * A hardware keyboard's shortcuts, the desktop layout's (harns-layout's harns.keys.json and agent-chat/keys.js) where it
 * has them. The first that fits a press is taken; every other key is the app's own. `needs`: "box", the message box has
 * the focus; "recording", a dictation is under way; "voice", the box can dictate; "paste", it takes images; "menu", the
 * skills menu is open; "question", an agent's question waits and the box is empty; "scroll", a chat is on screen;
 * "views", an agent with both a chat and a terminal is; "agents", so are agents to walk; "panes", a tablet's panes are.
 */
export const KEY_TABLE = [
  { chord: VOICE_KEY, key: "voice", needs: ["voice"] },
  { chord: "enter", key: "saidSend", needs: ["recording"] },
  { chord: "shift-enter", key: "saidKeep", needs: ["recording"] },

  { chord: "up", key: "menuUp", needs: ["menu"] },
  { chord: "down", key: "menuDown", needs: ["menu"] },
  { chord: "enter", key: "menuEnter", needs: ["menu"] },
  { chord: "tab", key: "menuPick", needs: ["menu"] },

  { chord: "up", key: "questionUp", needs: ["question"] },
  { chord: "down", key: "questionDown", needs: ["question"] },
  { chord: "enter", key: "questionPick", needs: ["question"] },

  { chord: "enter", key: "enter", needs: ["box"] },
  { chord: "alt-enter", key: "queue", needs: ["box"] },
  { chord: "ctrl-v", key: "paste", needs: ["box", "paste"], image: true },
  { chord: "escape", key: "escape" },

  { chord: "ctrl-up", key: "scrollUp", up: "scrollEnd", needs: ["scroll"] },
  { chord: "ctrl-down", key: "scrollDown", up: "scrollEnd", needs: ["scroll"] },
  { chord: "alt-left", key: "chat", needs: ["views"], terminal: true },
  { chord: "alt-right", key: "terminal", needs: ["views"], terminal: true },

  { chord: "alt-up", key: "agentUp", needs: ["agents"], terminal: true },
  { chord: "alt-down", key: "agentDown", needs: ["agents"], terminal: true },
  { chord: "alt-shift-up", key: "machineUp", needs: ["agents"], terminal: true },
  { chord: "alt-shift-down", key: "machineDown", needs: ["agents"], terminal: true },
  { chord: "ctrl-alt-up", key: "subUp", needs: ["agents"], terminal: true },
  { chord: "ctrl-alt-down", key: "subDown", needs: ["agents"], terminal: true },
  { chord: "ctrl-b", key: "panes", needs: ["panes"] },
] as const satisfies readonly Binding[];

type Row = (typeof KEY_TABLE)[number];
/** What a press is called, "swipe" being two fingers moved left to right on a touchpad. */
export type Key = Row["key"] | Extract<Row, { up: string }>["up"] | "swipe";
/** What must hold for some of them to be taken. */
export type Need = Extract<Row, { needs: readonly string[] }>["needs"][number];
