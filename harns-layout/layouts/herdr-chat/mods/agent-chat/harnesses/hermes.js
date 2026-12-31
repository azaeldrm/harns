import { HERMES, HERMES_NOT_IN_CONTAINER } from "./builtin-commands.js";

/**
 * Hermes Agent (NousResearch): its CLI in a terminal, sessions in its home's state.db (core/readers/hermes.py), which
 * may be a container's. Skills run as `/name` commands, from its home's skills folder. It works in its own folder (a
 * container's workspace), not the one it's started in (`folder: false`). Its approvals are boxed numbered menus with the
 * keys to press outside the box (`prompt.boxed`, core/model/chat/prompts.js boxedMenu). In a container its commands
 * needing the machine's microphone or clipboard, or updating itself, can't work, so the menu leaves them out there.
 */
export default {
  id: "hermes",
  label: "Hermes",
  look: { accent: "#9484E8", bubble: "#423F4F", selected: "#4E4966", done: "#3FB98D" },
  title: { names: ["Hermes Agent", "Hermes"] },
  images: "path",
  mirror: false,
  prompt: { boxed: true },
  box: null,
  folder: false,
  switching: { screenModel: { pattern: "☤ ([^·\\n]+?) · " } },
  skills: { triggers: ["/"], invoke: "/", user: ["{hermes}/skills"], project: [], skip: [] },
  commands: { builtin: HERMES, user: [], project: [], notIn: { container: HERMES_NOT_IN_CONTAINER } },
  compact: { command: "/compress", exclude: ["--preview"] },
  reader: "hermes",
};
