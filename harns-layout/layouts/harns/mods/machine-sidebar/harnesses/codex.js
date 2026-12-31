import { CODEX } from "./builtin-commands.js";
import { codexThread, daemonChoices, daemonReply } from "./codex-daemon.js";

export default {
  id: "codex",
  label: "Codex",
  look: { accent: "#19B58D", bubble: "#2C483F", selected: "#29584A", done: "#3FB98D" },
  title: { names: ["Codex"], tail: " | " },
  images: "paste",
  mirror: true,
  first: { image: "--image", commands: false },
  prompt: { columns: true, notes: true },
  modes: { default: "Default mode", plan: "Plan mode" },
  switching: {
    model: "/model {model}", effort: "/model {model} --reasoning={effort}", nextMode: ["shift+tab"],
    screenMode: { pattern: "(Plan mode) \\(shift\\+tab", names: { "plan mode": "Plan mode" }, none: "Default mode" },
    screenModel: { pattern: "(?:^|\\n)\\s*([A-Za-z][\\w.-]*\\d[\\w.-]*)(?: (?:none|minimal|low|medium|high|xhigh))? · " },
    screenEffort: { pattern: "(?:^|\\n)\\s*[A-Za-z][\\w.-]*\\d[\\w.-]* (none|minimal|low|medium|high|xhigh) · " },
  },
  box: { style: "mark", mark: "›", stopAtBlank: true },
  skills: { triggers: ["$", "/"], invoke: "$", user: ["~/.codex/skills", "~/.agents/skills"], project: [".codex/skills", ".agents/skills"], skip: [], enterTwice: true },
  commands: { builtin: CODEX, user: ["~/.codex/prompts"], project: [], prefix: "prompts:" },
  compact: { command: "/compact" },
  daemon: { thread: codexThread, choices: daemonChoices, reply: daemonReply },
  reader: "codex",
};
