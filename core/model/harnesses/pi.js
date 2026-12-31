import { PI } from "./builtin-commands.js";

export default {
  id: "pi",
  label: "Pi",
  look: { accent: "#4F7FD6", bubble: "#E8EEF8", selected: "#D9E3F3", done: "#2F8F64" },
  title: { names: ["Pi", "\u03c0"] },
  images: "path",
  mirror: true,
  prompt: {},
  box: { style: "rules" },
  skills: { triggers: ["/"], invoke: "/skill:", user: ["~/.pi/agent/skills", "~/.agents/skills"], project: [".pi/skills", ".agents/skills"], skip: [] },
  commands: { builtin: PI, user: ["~/.pi/agent/prompts"], project: [".pi/prompts"], extensions: { user: ["~/.pi/agent/extensions"], project: [".pi/extensions"] } },
  compact: { command: "/compact" },
  reader: "pi",
  efforts: ["off", "minimal", "low", "medium", "high", "xhigh"],
  switching: {
    nextEffort: ["shift+tab"],
    screenEffort: { pattern: "(?:Thinking level: |π [^•\\n]*•\\W*)(off|minimal|low|medium|high|xhigh)\\b" },
    screenModel: { pattern: "π ([^•\\n(]+?)\\s*(?:\\([^)\\n]*\\)\\s*)?•" },
  },
};
