import { HERMES } from "./builtin-commands.js";

/**
 * Hermes Agent (NousResearch): its CLI in a terminal, sessions in its home's state.db (core/readers/hermes.py), which
 * may be a container's. Skills run as `/name` commands, from its home's skills folder. It works in its own folder (a
 * container's workspace), not the one it's started in (`folder: false`). Its approvals are boxed numbered menus with the
 * keys to press outside the box (`prompt.boxed`, core/model/chat/prompts.js boxedMenu).
 */
export default {
  id: "hermes",
  label: "Hermes",
  images: "path",
  mirror: false,
  prompt: { boxed: true },
  box: null,
  folder: false,
  skills: { triggers: ["/"], invoke: "/", user: ["{hermes}/skills"], project: [], skip: [] },
  commands: { builtin: HERMES, user: [], project: [] },
  reader: "hermes",
};
