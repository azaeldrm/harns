import { AppState } from "react-native";
import { agentView, programOf } from "@harns/core/model/agents.js";
import { HarnsSsh } from "harns-ssh";
import { useMachines, useSettings, useTerminals } from "@/stores";
import { answer, previewKey, readPrompt, yesNoIndex } from "./answer";
import { trace } from "@/dev/trace";
import { links } from "./links";
import { viewing } from "./viewing";
import { sessionKey } from "./session-key";
import { background } from "@/services/background";

export type Notice = { id: string; channel: "needs-you" | "agent-done"; title: string; body: string; link: string; yes: string | null; no: string | null; expect?: string };

const link = (machine: string, address: string) => `harns://agent/${encodeURIComponent(machine)}/${encodeURIComponent(address)}`;
/**
 * Whether Android shows all of `body` when the notification is expanded: about nine lines of text beside its buttons, at
 * about 33 characters a line on the S24 (30 assumed, as a margin).
 */
const SHOWN_LINES = 9, LINE_CHARS = 30;
export const fitsExpanded = (body: string) => body.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / LINE_CHARS)), 0) <= SHOWN_LINES;

const firstLine = (s: unknown) => (typeof s === "string" ? s : "").split("\n").map((l) => l.trim()).find(Boolean) ?? "";

/**
 * The needs-you notification for a blocked agent (SPEC §5.6): "<title> needs you", the status message or the prompt's
 * question as the body's first line, what the prompt asks about (its command) below it, and Yes / No when the prompt on
 * its screen offers both (Yes only when the expanded notification shows all of it).
 */
export function needsYouNotice(machineId: string, machineName: string, t: any, prompt: any): Notice {
  const v = agentView(t);
  const lines = ([] as unknown[]).concat(prompt?.question ?? []).filter((l): l is string => typeof l === "string").map((l) => l.trim()).filter(Boolean);
  const question = firstLine(lines.at(-1));
  const yes = yesNoIndex(prompt, "yes"), no = yesNoIndex(prompt, "no");
  const both = yes != null && no != null;
  const summary = firstLine(t?.status?.msg) || question || "It's waiting on you.";
  // what it asks about (the command, and why), shown when the notification is expanded: Yes from the lock screen
  // shouldn't approve a command the person hasn't seen
  const about = (summary === question ? lines.slice(0, -1) : lines).join("\n");
  const body = [[summary, machineName].filter(Boolean).join(" · "), about].filter(Boolean).join("\n");
  return {
    id: `needs:${machineId}/${t.address}`, channel: "needs-you",
    title: `${v.title} needs you`,
    body,
    link: link(machineId, t.address),
    // Yes only when all it asks about can be read in the notification; otherwise No, or Open to read it in the chat
    yes: both && fitsExpanded(body) ? "Yes" : null, no: both ? "No" : null,
    expect: both ? previewKey(prompt) : undefined,
  };
}

/** The optional "done" notification when an agent finishes its turn (settings.notifyDone). */
export function doneNotice(machineId: string, machineName: string, t: any): Notice {
  const v = agentView(t);
  return { id: `done:${machineId}/${t.address}`, channel: "agent-done", title: `${v.title} finished`, body: [v.folder, machineName].join(" · "), link: link(machineId, t.address), yes: null, no: null };
}

/** What changed for one agent between two status updates: it started waiting, stopped waiting, or finished. */
export function transition(before: string | undefined, after: string | undefined): "blocked" | "unblocked" | "done" | null {
  if (after === "blocked" && before !== "blocked") return "blocked";
  if (before === "blocked" && after !== "blocked") return "unblocked";
  if (before === "working" && (after === "done" || after === "idle")) return "done";
  return null;
}

/**
 * Posts and clears notifications as agents change state, whenever the person isn't looking at that agent's conversation
 * (the app in the background, or open on another screen); answers Yes / No from them through the same path as the in-app
 * card. Opening a conversation clears its notifications. Only main sessions notify when they finish (a sub-session reports to its parent); any session that needs the person does.
 */
export class Notifier {
  private last = new Map<string, string | undefined>();
  private posted = new Map<string, { machine: string; address: string; program: string | null; expect?: string }>();
  private started = false;

  start() {
    if (this.started) return;
    this.started = true;
    useTerminals.subscribe((s) => this.onTerminals(s.byMachine));
    HarnsSsh.addListener("onNotificationAction", (e) => background(this.onAction(e.id, e.action)));
    AppState.addEventListener("change", (s) => { if (s === "active") this.seen(viewing.get()); });
    viewing.subscribe((key) => { if (AppState.currentState === "active") this.seen(key); });
  }

  private onTerminals(byMachine: Record<string, { terminals?: Record<string, any> }>) {
    const settings = useSettings.getState();
    const machines = useMachines.getState().machines;
    const active = AppState.currentState === "active", on = viewing.get();
    const listed = new Set<string>();
    for (const [mid, m] of Object.entries(byMachine)) {
      for (const t of Object.values(m?.terminals ?? {})) {
        const key = `${mid}/${t.address}`;
        // what it was is remembered per session: a new program at a reused address starts afresh
        const session = sessionKey(mid, t.address, t.created_ms);
        listed.add(session);
        const before = this.last.get(session), after = t?.status?.state;
        this.last.set(session, after); // first sight of an agent already waiting counts: harns hasn't told anyone yet
        const change = transition(before, after);
        if (change) { if (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") trace(`notifier ${key} ${before}→${after}: ${change}; app ${AppState.currentState}, needs-you ${settings.notifyNeedsYou}`); }
        const away = !active || on !== key; // not looking at this conversation
        const name = machines.find((x) => x.id === mid)?.name ?? mid;
        if (change === "blocked" && away && settings.notifyNeedsYou) background(this.postNeedsYou(mid, name, t));
        else if (change === "unblocked") this.clear(`needs:${key}`);
        // a sub-session's finishing tells the agent that started it, not the person; its questions still need them
        else if (change === "done" && away && !t?.parent && settings.notifyDone) this.post(doneNotice(mid, name, t), mid, t);
      }
    }
    for (const s of this.last.keys()) if (!listed.has(s)) this.last.delete(s);
  }

  /** Reads the prompt (briefly) for Yes / No, then posts; a slow read posts without the buttons (AC 20: within 3 s). */
  private async postNeedsYou(mid: string, name: string, t: any) {
    const conn = links.service(mid)?.conn;
    const program = programOf(t);
    const prompt = conn ? await Promise.race([readPrompt(conn, t.address, program).catch(() => null), new Promise((r) => setTimeout(() => r(null), 1500))]) : null;
    // the agent may have moved on while its prompt was read (answered elsewhere, or it unblocked): post nothing then
    if (this.last.get(sessionKey(mid, t.address, t.created_ms)) !== "blocked") return;
    if (AppState.currentState === "active" && viewing.get() === `${mid}/${t.address}`) return; // opened meanwhile: the card shows it
    const n = needsYouNotice(mid, name, t, prompt);
    if (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1") trace(`notifier post ${n.id} "${n.title}" yes/no ${Boolean(n.yes)}`);
    this.post(n, mid, t);
  }

  private post(n: Notice, mid: string, t: any) {
    HarnsSsh.notify(n.id, n.channel, n.title, n.body, n.link, n.yes, n.no);
    this.posted.set(n.id, { machine: mid, address: t.address, program: programOf(t), expect: n.expect });
  }

  /** The conversation now in front: its notifications have been seen. */
  private seen(key: string | null) {
    if (!key) return;
    this.clear(`done:${key}`);
    this.clear(`needs:${key}`);
  }

  private clear(id: string) {
    if (!this.posted.delete(id)) return;
    HarnsSsh.clearNotification(id);
  }

  private async onAction(id: string, action: "yes" | "no") {
    const p = this.posted.get(id);
    const conn = p ? links.service(p.machine)?.conn : undefined;
    this.clear(id);
    if (!p || !conn || !p.expect) return;
    await answer(conn, p.address, p.program, p.expect, (prompt) => yesNoIndex(prompt, action)).catch(() => {});
  }
}

export const notifier = new Notifier();
