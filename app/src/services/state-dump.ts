import Constants from "expo-constants";
import { HarnsBridge } from "harns-bridge";
import { HarnsPhone } from "harns-phone";
import { drafts } from "@/services/drafts";
import { COMMAND, STARTABLE } from "@/services/new-agent";
import { queue } from "@/services/queue";
import { database } from "@/storage/db";
import { useMachines, useSettings } from "@/stores";
import type { Machine } from "@/stores/machines";
import type { Settings } from "@/stores/settings";

// Only what's marked true here is dumped. A new setting or machine field doesn't compile until it's marked: true only for
// what may end up in an agent's chat or a bug report, so never a key, a token, or text someone wrote.
const SETTINGS: Record<keyof Settings, boolean> = {
  colors: true, openAsChat: true, defaultView: true, appFont: true, chatFont: true, terminalFont: true, terminalFontSize: true,
  notifyNeedsYou: true, notifyDone: true, watchIdleStopMin: true, watchMaxHours: true, statsParts: true, modelsStyle: true,
  modelsSpan: true, contextBar: true, voiceInput: true, voiceEngine: true, voiceAfter: true, voiceMobileData: true, version: true,
};
const MACHINE: Record<keyof Machine, boolean> = {
  id: true, name: true, user: true, local: true, addedMs: true, hostKey: false, hcPath: false, coreId: false,
};

function only<T extends object>(from: T, allowed: Record<keyof T, boolean>): Partial<T> {
  return Object.fromEntries(Object.entries(from).filter(([k]) => Object.hasOwn(allowed, k) && allowed[k as keyof T])) as Partial<T>;
}

/** A count, or null when it can't be read: the rest of the dump is still worth having. */
function count(read: () => number): number | null { try { return read(); } catch { return null; } }

/** harns's state for `dumpsys` (docs/operations.md): what it's set to and connected to, and how much it holds, never the texts. */
export function stateDump() {
  const { machines, states } = useMachines.getState();
  const phone = HarnsPhone.hasToolset(), local = machines.find((m) => m.local);
  const status = phone ? HarnsPhone.status(STARTABLE.map((p) => COMMAND[p])) : null;
  return {
    app: { version: Constants.expoConfig?.version ?? null, commit: process.env.EXPO_PUBLIC_COMMIT ?? null, thisPhone: phone },
    settings: only<Settings>(useSettings.getState(), SETTINGS),
    /** In the person's order; `name` is also the address. */
    machines: machines.map((m) => ({ ...only(m, MACHINE), state: states[m.id]?.state ?? null })),
    counts: {
      drafts: count(() => Object.keys(drafts.all()).length),
      queuedMessages: count(() => queue.owners().reduce((n: number, owner: string) => n + queue.list(owner).length, 0)),
      cachedChats: count(() => database().getFirstSync<{ n: number }>("SELECT count(*) AS n FROM transcripts")?.n ?? 0),
    },
    thisPhone: status && {
      toolsUnpacked: status.unpacked,
      hcConnected: local !== undefined && states[local.id]?.state === "connected",
      harnesses: STARTABLE.filter((p) => status.commands.includes(COMMAND[p])),
    },
  };
}

/** Answers `dumpsys` from now on. Called once as JS starts (index.ts), screens or not. */
export function answerDumps() {
  HarnsBridge.addListener("onDump", ({ id }) => {
    let json: string;
    try { json = JSON.stringify(stateDump(), null, 2); } catch { json = '{"error":"harns couldn\'t read its state"}'; }
    HarnsBridge.respondToDump(id, json);
  });
  HarnsBridge.listenForDumps();
}
