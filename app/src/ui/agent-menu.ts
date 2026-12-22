import { router } from "expo-router";
import { openAgent } from "@/services/open-agent";
import { Alert } from "react-native";
import * as Clipboard from "expo-clipboard";
import { agentView } from "@harns/core/model/agents.js";
import { actionOf, menuItems } from "@harns/core/model/agent-menu.js";
import { agentActions } from "@/services/agent-actions";
import { refreshPast } from "@/services/past-controller";
import { links } from "@/services/links";
import { sessionKey } from "@/services/session-key";
import { useTerminals } from "@/stores";
import { views } from "@/ui/terminal/views";
import type { IconName } from "@/ui/Icon";
import { background } from "@/services/background";

/** What the phone leaves out of the desktop's agent menu. */
export const PHONE_WITHOUT = ["peek", "message"];

export type MenuRow = { id: string; icon: IconName; label: string; danger: boolean; onPress: () => void };

/**
 * An agent's menu (core/model/agent-menu.js, the desktop's right-click menu, less what the phone can't offer), with what
 * each item does: the same from a long press on the home screen and from ⋯ in its conversation. `inChat` leaves out
 * Open chat / Open terminal (the conversation switches between them itself); `done` runs once an item has acted;
 * `rename` starts renaming (the caller shows the box), `closed` after the agent is closed.
 */
export function agentMenu(machine: string, address: string, term: any, o: { inChat?: boolean; done: () => void; rename: (current: string) => void; closed?: () => void }): MenuRow[][] {
  const v = agentView(term);
  const conn = links.service(machine)?.conn;
  const act = conn ? agentActions(conn, address) : null;
  const run = (fn?: () => Promise<unknown>) => () => background((async () => { try { await fn?.(); } catch {} o.done(); })());
  const folder = v.cwd || null;
  const shell = !v.program; // a plain terminal: its own short menu
  const without = o.inChat ? [...PHONE_WITHOUT, "chat", "terminal"] : term.parent ? [...PHONE_WITHOUT, "chat"] : PHONE_WITHOUT; // a tap on a sub-agent opens it
  const groups = menuItems({ sub: Boolean(term.parent), shell, pinned: v.pinned, folder, canRename: true, without });
  const open = (view: "chat" | "terminal") => () => {
    views.set(sessionKey(machine, address, term.created_ms), view);
    openAgent(machine, address, "replace");
  };
  const doIt: Record<string, () => void> = {
    chat: open("chat"),
    terminal: open("terminal"),
    interrupt: run(act?.interrupt),
    pin: run(act ? () => act.pin(!v.pinned) : undefined),
    rename: () => o.rename(v.title),
    copy: run(() => Clipboard.setStringAsync(folder ?? "")),
    new: () => { o.done(); router.push({ pathname: "/new", params: { machine, ...(folder ? { folder } : {}) } }); },
    close: () => {
      const plan = actionOf("close", { address, name: v.title, shell }, {}) as { confirm?: { title: string; detail: string } };
      Alert.alert(plan.confirm?.title ?? `Close ${v.title}?`, plan.confirm?.detail ?? "", [
        { text: "Cancel", style: "cancel" }, { text: "Close", style: "destructive", onPress: async () => {
          await act?.close(useTerminals.getState().byMachine[machine]?.terminals ?? {}).catch(() => {});
          background(refreshPast(machine)); // it lists under Past now it isn't running
          (o.closed ?? o.done)();
        } }]);
    },
  };
  return groups.map((g: any[]) => g.filter((it) => doIt[it.id]).map((it) => ({ id: it.id, icon: it.glyph as IconName, label: String(it.label).replace(/…$/, ""), danger: Boolean(it.danger), onPress: doIt[it.id] })))
    .filter((g: MenuRow[]) => g.length);
}

/** Renames an agent (by label, so any agent can be). */
export async function renameAgent(machine: string, address: string, name: string) {
  const conn = links.service(machine)?.conn;
  if (conn) await agentActions(conn, address).rename(name).catch(() => {});
}
