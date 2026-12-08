import { shared, terminals } from "herdr";
import { nameOfSession, nameOfSub } from "./session-title.js";

/**
 * What to call the session of the agent at `address` (nameOfSession): by its pane's title, else the title its harness
 * keeps, which agent-chat read and shares (`herdr-chat.titles`; not one of an earlier terminal at that address), else its
 * terminal's name; "" when none says anything. `all` is terminals(), from a caller that names several.
 */
export function namedSession(pane, address, all = terminals(), name = nameOfSession) {
  const terminal = all.find(t => t.address === address), kept = (shared("herdr-chat.titles") ?? {})[address];
  const logged = kept && kept.updatedAt * 1000 >= (terminal?.created_ms ?? 0) ? kept.title : "";
  return name(pane, { logged, name: terminal?.name });
}

/**
 * What to call sub-agent `k` (a terminal with a parent), by the rule the phone uses too (nameOfSub): its terminal title,
 * else its terminal's name, else the title its harness keeps; then its template or program; "" when none says anything. A helper terminal that runs
 * no agent program goes by its name.
 */
export function namedSub(k, all = terminals()) {
  const source = { title: k.title, program: k.program, app: k.status?.app ?? k.app, cwd: k.cwd };
  return (k.program ? namedSession(source, k.address, all, nameOfSub) : k.name) || k.template || k.program?.name || "";
}
