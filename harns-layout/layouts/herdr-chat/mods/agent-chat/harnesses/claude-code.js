import { CLAUDE_CODE } from "./builtin-commands.js";

export default {
  id: "claude-code",
  label: "Claude Code",
  look: { accent: "#D97757", bubble: "#4E3D35", selected: "#63453A", done: "#3FB98D" },
  title: { names: ["Claude Code", "Claude"] },
  images: "mention",
  mirror: true,
  first: { builtin: true },
  prompt: {},
  modes: { default: "Ask before edits", acceptEdits: "Accept edits", plan: "Plan mode", auto: "Auto mode", bypassPermissions: "Bypass permissions", dontAsk: "Don't ask" },
  models: [
    { id: "claude-opus-5-5", alias: "opus", name: "Opus 5.5", window: 1000000 },
    { id: "claude-sonnet-5-5", alias: "sonnet", name: "Sonnet 5.5" },
    { id: "claude-haiku-5-5", alias: "haiku", name: "Haiku 5.5" },
    { id: "claude-fable-5-2", alias: "fable", name: "Fable 5.2" },
  ],
  efforts: ["low", "medium", "high", "xhigh", "max"],
  switching: {
    model: "/model {model}", effort: "/effort {effort}", nextMode: ["shift+tab"],
    screenMode: {
      pattern: "(auto mode|manual mode|accept edits|plan mode|bypass permissions) on",
      names: { "auto mode": "Auto mode", "manual mode": "Ask before edits", "accept edits": "Accept edits", "plan mode": "Plan mode", "bypass permissions": "Bypass permissions" },
    },
  },
  box: { style: "mark", mark: "❯", stopAtBlank: false },
  skills: { triggers: ["/"], invoke: "/", user: ["~/.claude/skills"], project: [".claude/skills"], skip: ["synced"] },
  commands: { builtin: CLAUDE_CODE, user: ["~/.claude/commands"], project: [".claude/commands"], nest: ":" },
  compact: { command: "/compact" },
  reader: "claude-code",
};
