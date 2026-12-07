import { shared, terminals } from "herdr";
import { nameOfSession } from "./session-title.js";

/**
 * What to call the session of the agent at `address` (nameOfSession): by its pane's title, else the title its harness
 * keeps, which agent-chat read and shares (`herdr-chat.titles`; not one of an earlier terminal at that address), else its
 * terminal's name; "" when none says anything. `all` is terminals(), from a caller that names several.
 */
export function namedSession(pane, address, all = terminals()) {
  const terminal = all.find(t => t.address === address), kept = (shared("herdr-chat.titles") ?? {})[address];
  const logged = kept && kept.updatedAt * 1000 >= (terminal?.created_ms ?? 0) ? kept.title : "";
  return nameOfSession(pane, { logged, name: terminal?.name });
}
