import { ANTIGRAVITY } from "./builtin-commands.js";

/**
 * Google's Antigravity CLI (`agy`): hc names its app `antigravity` (the process may show as `agy`). Its log is
 * ~/.gemini/antigravity-cli/brain/<conversation>/.system_generated/logs/transcript_full.jsonl (core/readers/
 * antigravity.py). Skills run as `/name` commands, from ~/.agents/skills and a project's .agents/skills. Its model ids
 * carry the effort (`gemini-4-hydrogen-medium`): `/model` takes one, `/effort` changes just the effort. Shift+Tab cycles
 * auto → plan → default → accept-edits; the footer names the mode (none in default), model and effort. Its trust
 * question and permission dialogs are arrow menus, answered only when the person taps.
 */
export default {
  id: "antigravity",
  label: "Antigravity",
  look: { accent: "#3F7FD9", bubble: "#E7EEF8", selected: "#D9E5F5", done: "#2F8F64" },
  title: { names: ["Antigravity", "agy"] },
  images: "path",
  mirror: false,
  first: { message: "--prompt-interactive" },
  prompt: { working: "(?:^\\s*|·\\s*)esc to cancel\\b" },
  box: null,
  modes: { default: "Default", auto: "Auto mode", plan: "Plan mode", "accept-edits": "Accept edits" },
  models: [{ id: "gemini-4-hydrogen", alias: "gemini-4-hydrogen-medium", name: "Gemini 4 Hydrogen" }],
  efforts: ["low", "medium", "high", "xhigh"],
  switching: {
    model: "/model {model}", effort: "/effort {effort}", nextMode: ["shift+tab"],
    screenMode: {
      pattern: "(auto|plan|accept-edits) · [^·\\n]+ · \\w+",
      names: { auto: "Auto mode", plan: "Plan mode", "accept-edits": "Accept edits" },
      none: "Default",
    },
    screenEffort: { pattern: "· (low|medium|high|xhigh)(?=[ \\t]*(?:\\n|$))" },
  },
  skills: { triggers: ["/"], invoke: "/", user: ["~/.agents/skills", "~/.gemini/config/skills"], project: [".agents/skills", ".agent/skills", "_agents/skills", "_agent/skills"], skip: [] },
  commands: { builtin: ANTIGRAVITY, user: [], project: [] },
  compact: { command: "/compact" },
  activity: "log",
  reader: "antigravity",
};
