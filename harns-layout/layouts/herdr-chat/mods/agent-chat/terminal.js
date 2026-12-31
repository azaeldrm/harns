import * as herdr from "herdr";
import { hc, exec, appHome, focused, agents, terminals } from "herdr";
import { onWindows, modFile, base64Utf8, runsWindows } from "./platform.js";
import { harnessFor } from "./harnesses/index.js";
import { recordedSessions } from "./model/session.js";

/**
 * The agent the chat shows: the focused tab's agent, the focused one when there are several, or the sub-agent shown in
 * its pane (herdr's terminal.show): then `parentPane` is that pane, as a sub-agent has none of its own.
 */
export function target() {
  const f = focused();
  if (!f) return null;
  const sub = f.shown && subAgentTargets().find(t => t.address === f.shown);
  if (sub) return { ...sub, parentPane: f.pane };
  const mine = agents().filter(x => x.tab === f.tab && x.space === f.space && harnessFor(x.app));
  const a = mine.find(x => x.address === f.terminal) ?? mine[0];
  return a ? agentTarget(a, terminals()) : null;
}

/** Every agent the chat can show, as target() describes one (the background keeps them read). */
export function agentTargets() {
  const terms = terminals();
  return agents().filter(x => harnessFor(x.app)).map(a => agentTarget(a, terms));
}

/**
 * Sub-agents (terminals an agent started, running a harness the chat reads) as targets like agentTargets', for the
 * background reads that share each one's context: herdr's agents() lists only the agents in panes.
 */
export function subAgentTargets() {
  const terms = terminals(), listed = new Set(agents().map(a => a.address));
  const appOf = t => t.report?.app ?? t.program?.key;
  return terms.filter(t => t.parent && !listed.has(t.address) && harnessFor(appOf(t)) && (t.state ?? "live") === "live")
    .map(t => agentTarget({ address: t.address, pane: null, app: appOf(t), program: t.program, status: t.status, title: t.title }, terms));
}

function agentTarget(a, terms) {
  const term = terms.find(x => x.address === a.address), harness = harnessFor(a.app);
  return {
    address: a.address, pane: a.pane, app: a.app, harness, label: harness.label, program: a.program,
    status: a.status, title: a.title, remote: a.address.includes("/"),
    machine: a.address.includes("/") ? a.address.split("/")[0] : null,
    pid: term?.pid ?? 0, created: term?.created_ms ?? 0, cwd: term?.cwd ?? "",
    recorded: recordedSessions(term, harness),
    activity: term?.report?.msg ?? term?.status?.msg ?? "",
    kind: term?.report?.kind ?? term?.status?.kind ?? "",
    turn: term?.turn ?? null, statusMs: term?.status_ms ?? null,
  };
}

/**
 * Reads the trailing rows from an attached terminal view without spawning `hc read`, or returns null when the terminal
 * has no attached view (background/unattached) or the requested span exceeds herdr's 128-row window.
 */
export function screenFromRows(address, lines, readRows = herdr.terminalRows) {
  if (typeof readRows !== "function" || lines > 100) return null;
  const probe = readRows(address, 0, 1);
  if (!probe || probe.total <= 0) return null;
  const count = Math.min(128, Math.max(1, lines) + 28);
  const from = Math.max(0, probe.total - count);
  const snap = from === 0 && count === 1 ? probe : readRows(address, from, count);
  if (!snap?.rows?.length) return null;
  let text = "";
  for (let i = 0; i < snap.rows.length; i++) {
    const line = snap.rows[i].cells.map(c => c.text || " ").join("").trimEnd();
    text += i === 0 ? line : (snap.rows[i - 1].wrapped ? line : `\n${line}`);
  }
  return text;
}

/** The screen plus `lines` of history, or null when it can't be read. */
export async function readScreen(t, lines) {
  const direct = screenFromRows(t.address, lines);
  if (direct != null) return direct;
  const r = await hc(["read", t.address, "--lines", String(lines)]);
  return r.code === 0 ? r.stdout : null;
}

/** The screen's end as prompts are judged on (what the question card and its checks compare). */
export async function readPrompt(t) {
  const screen = await readScreen(t, 26);
  return screen == null ? null : screen.trim().slice(-4000);
}

/** Types `text` into the agent and presses Enter, as the person (after `--`: a message may start with "-"). */
export async function sendMessage(t, text, force) {
  const forced = force ? ["--force"] : [];
  if (t.remote && !(await runsWindows(t.machine))) return exec("sh", ["-c", 'h=$(command -v hc || echo "$HOME/.local/bin/hc"); exec env -u HC_TERMINAL_ID -u HC_SCOPE "$h" send "$@"',
    "hc-send", ...forced, "--", t.address.slice(t.address.indexOf("/") + 1), text], { on: t.machine });
  if (onWindows()) return exec("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File",
    `${appHome()}\\mods\\agent-chat\\send.ps1`, "-Address", t.address, "-Text64", base64Utf8(text), ...(force ? ["-Force"] : [])]);
  return exec("env", ["-u", "HC_TERMINAL_ID", "-u", "HC_SCOPE", "hc", "send", ...forced, "--", t.address, text]);
}

/** Presses the agent's stop key (Esc for an agent, Ctrl+C otherwise) and reports what happened. */
export async function interruptAgent(t) {
  const r = await hc(["interrupt", "--json", "--timeout", "5", t.address]);
  try { return JSON.parse(r.stdout); } catch { return { outcome: r.code === 0 ? "unknown" : "failed", error: (r.stderr || "").trim() }; }
}

/** Presses named keys in the terminal (up, down, enter, esc, …). */
export function pressKeys(t, keys) {
  return hc(["keys", t.address, ...keys]);
}

/**
 * input-box.py: `read`, `set` (a JSON list of pastes) or `paste` on the agent's own input box, or `step` for a prompt's
 * current step.
 */
export async function inputBox(command, t, ...args) {
  const shape = command === "read" || command === "set" ? [JSON.stringify(t.harness.box)] : [];
  const r = await exec("python3", ["-I", modFile("input-box.py"), command, t.address, ...shape, ...args]).catch(e => ({ code: 1, stderr: String(e) }));
  if (r.code !== 0) return { ok: false, box: null, error: (r.stderr || r.stdout || `input-box.py ${command} failed`).trim() };
  let box = null;
  try { box = r.stdout.trim() ? JSON.parse(r.stdout).box ?? null : null; } catch {}
  return { ok: true, box, error: "" };
}
