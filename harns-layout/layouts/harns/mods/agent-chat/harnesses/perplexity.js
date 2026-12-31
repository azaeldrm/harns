import { PERPLEXITY } from "./builtin-commands.js";

/**
 * Perplexity Computer CLI (`perplexity computer`): hc names its app `perplexity`. Its transcript is a JSONL log of
 * upserted items (core/readers/perplexity.py), named for the session id its sessions/<pid>.json maps the CLI process
 * to. Personal skills run as `/user:<name>` from ~/.perplexity/skills/user (built-in, Project, organization and
 * repository skills aren't local folders the menu can list the same way). There is no `/compact`: long sessions are
 * compacted automatically. `/model` and `/effort` choose for new sessions only, so mid-session switching isn't offered.
 */
export default {
  id: "perplexity",
  label: "Perplexity",
  // Transcripts record only one-line thought summaries, so callers label them as summaries.
  thoughts: "summary",
  look: { accent: "#2DA9B6", bubble: "#2F4646", selected: "#2F5457", done: "#3FB98D" },
  title: { names: ["Perplexity", "Perplexity Computer"] },
  images: "path",
  mirror: false,
  prompt: {},
  box: null,
  skills: { triggers: ["/"], invoke: "/user:", user: ["~/.perplexity/skills/user"], project: [], skip: [] },
  commands: { builtin: PERPLEXITY, user: [], project: [] },
  reader: "perplexity",
};
