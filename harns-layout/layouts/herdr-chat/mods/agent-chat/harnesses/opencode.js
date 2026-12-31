import { OPENCODE } from "./builtin-commands.js";

export default {
  id: "opencode",
  label: "OpenCode",
  look: { accent: "#E38A54", bubble: "#504035", selected: "#664B39", done: "#3FB98D" },
  title: { names: ["OpenCode", "OC"] },
  images: "path",
  mirror: false,
  first: { message: "--prompt" },
  prompt: { byNumber: true },
  box: null,
  skills: { triggers: ["/", "@"], invoke: "@", user: ["~/.config/opencode/skills", "~/.claude/skills", "~/.agents/skills"], project: [".opencode/skills", ".claude/skills", ".agents/skills"], skip: [], enterTwice: true },
  commands: { builtin: OPENCODE, user: ["~/.config/opencode/command", "~/.config/opencode/commands"], project: [".opencode/command", ".opencode/commands"], nest: "/", config: { user: ["~/.config/opencode/opencode.json", "~/.config/opencode/opencode.jsonc"], project: ["opencode.json", "opencode.jsonc"], key: "command" } },
  compact: { command: "/compact" },
  reader: "opencode",
  recordsSessions: true,
  modes: { build: "Build", plan: "Plan" },
  switching: { nextMode: ["tab"], screenMode: { pattern: "\u2503\\s+([A-Z][\\w-]*) \u00b7 " } },
};
