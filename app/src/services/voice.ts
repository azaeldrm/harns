import { useEffect, useState } from "react";
import { Linking, PermissionsAndroid } from "react-native";
import type { ModelId, ModelState, VoiceErrorCode } from "harns-voice";
import { background } from "@/services/background";
import { fixSpelling } from "@/services/spelling";
import { useDictation, useSettings } from "@/stores";
import type { LastDictation } from "@/stores/dictation";
import type { VoiceEngine } from "@/stores/settings";

// loaded when first used, so the composer (which only needs withSaid) never fails on a build without the module
const native = (): typeof import("harns-voice").HarnsVoice => require("harns-voice").HarnsVoice;

/** Whether a speech app answers here (Hex, or Android's own), so the composer offers its mic. */
export function canDictate(): boolean {
  try { return native().answerer() != null; } catch { return false; }
}

/**
 * What was said, by the phone's speech app: Hex's voice bar over harns when Hex answers speech requests, else Android's
 * default (harns records nothing itself). Null when it was cancelled or nothing was heard; throws with a line to show.
 */
export async function dictate(): Promise<string | null> {
  try {
    const said = await native().listen();
    return said?.trim() || null;
  } catch (e) {
    throw new Error((e as { code?: string })?.code === "none"
      ? "No speech app answers here. In Hex, turn on Labs › Keyboard › Answer apps' speech requests."
      : "Couldn't start voice input.");
  }
}

/** The box's text with what was said added: alone in an empty box, else after what's there with a space. */
export function withSaid(text: string, said: string): string {
  return !text ? said : /\s$/.test(text) ? text + said : `${text} ${said}`;
}

/**
 * What was said put where the cursor was (`at`, the selection when the mic was tapped: a selected range is replaced),
 * with a space between it and a word on either side; at the end without `at`. Gives the text and where the cursor goes
 * (just after the words).
 */
export function insertSaid(text: string, said: string, at?: { start: number; end: number }): { text: string; cursor: number } {
  const start = Math.max(0, Math.min(at?.start ?? text.length, text.length));
  const end = Math.max(start, Math.min(at?.end ?? start, text.length));
  const before = text.slice(0, start), after = text.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after && !/^[\s.,;:!?)\]}]/.test(after) ? " " : "";
  const head = before + lead + said + trail;
  return { text: head + after, cursor: before.length + lead.length + said.length };
}

// ─── Which engine ───

/** The models' names in the app. */
export const MODEL_NAMES: Record<ModelId, string> = { whisper: "Whisper", nano: "Cohere nano", whisperNpu: "Whisper on NPU" };
export const MODELS = Object.keys(MODEL_NAMES) as ModelId[];

/** Shared-file dependencies between user-visible models (e.g. Whisper on NPU reads Whisper's decoder file). */
export const MODEL_DEPENDENCIES: Partial<Record<ModelId, ModelId>> = { whisperNpu: "whisper" };

/** Models that depend on `model`'s shared files. */
export function dependentsOf(model: ModelId): ModelId[] {
  return MODELS.filter((m) => MODEL_DEPENDENCIES[m] === model);
}

/** Models in `available` that currently hold files on the phone and depend on `model`. */
export function dependentsUsing(model: ModelId, states: Record<ModelId, ModelState>, available: readonly ModelId[] = MODELS): ModelId[] {
  return available.filter((m) => {
    if (MODEL_DEPENDENCIES[m] !== model) return false;
    const st = states[m];
    return st.status === "ready" || st.status === "needs" || st.bytes > 0;
  });
}

/** Whether `engine` can run right now with the installed models and speech app availability. */
export function engineCanRun(engine: VoiceEngine, states: Record<ModelId, ModelState> | null, hex: boolean, npu = npuSupported()): boolean {
  const eff = effectiveEngine(engine, npu);
  if (eff === "hex") return hex;
  return states?.[eff]?.status === "ready";
}

/** Next runnable engine when the selected engine is deleted: another ready model first, then Hex if answering, else null. */
export function fallbackEngineAfterDelete(deleted: readonly ModelId[], states: Record<ModelId, ModelState>, available: readonly ModelId[], hex: boolean): VoiceEngine | null {
  const next = available.find((m) => !deleted.includes(m) && states[m].status === "ready");
  return next ?? (hex ? "hex" : null);
}

/** Whether this phone has the NPU Whisper on NPU is built for; false on a build without the module. */
export function npuSupported(): boolean {
  try { return Boolean(native().npuSupported()); } catch { return false; }
}

/** A stored "whisperNpu" choice behaves as Whisper on phones without that NPU, without overwriting the setting. */
export function effectiveEngine(engine: VoiceEngine, npu = npuSupported()): VoiceEngine {
  return engine === "whisperNpu" && !npu ? "whisper" : engine;
}

/** A speech model's state, or null on a build without the module. */
export function modelState(model: ModelId): ModelState | null {
  try { return native().modelState(model); } catch { return null; }
}

/**
 * Who turns speech into text when the mic is tapped: a model on this phone (harns records in the box), "hex" (the phone's
 * speech app, Hex's voice bar), or null (no mic). Settings' engine is a preference: Hex chosen but not answering falls
 * back to a model that's on the phone (`ready`); a model chosen but not downloaded uses Hex once the person said so ("Use
 * Hex" on the error line, `hexMeanwhile`), and until then still records, so the tap says it's missing and offers the
 * download. One model never stands in for the other: they're there to be compared. On a phone without NPU support
 * (`npu: false`), "whisperNpu" maps to "whisper" and is never chosen.
 */
export function chooseEngine(o: { enabled: boolean; prefer: VoiceEngine; ready: readonly ModelId[]; hex: boolean; hexMeanwhile?: boolean; npu?: boolean }): VoiceEngine | null {
  if (!o.enabled) return null;
  const npu = o.npu ?? true;
  const prefer = effectiveEngine(o.prefer, npu);
  const ready = npu ? o.ready : o.ready.filter((m) => m !== "whisperNpu");
  if (prefer === "hex") return o.hex ? "hex" : ready[0] ?? null;
  if (ready.includes(prefer)) return prefer;
  return o.hex && o.hexMeanwhile ? "hex" : prefer;
}

/** "Use Hex" on the model-missing line: Hex takes dictation until the model is on the phone (this run of the app). */
let hexMeanwhile = false;
const meanwhileFans = new Set<() => void>();
export function hexForNow(on = true) { hexMeanwhile = on; meanwhileFans.forEach((f) => f()); }

/** Every model's state, following the downloads (onDownload) while mounted; null on a build without the module. */
export function useModelStates(): Record<ModelId, ModelState> | null {
  const [states, setStates] = useState(() => {
    const all = MODELS.map((m) => [m, modelState(m)] as const);
    return all.every(([, s]) => s) ? Object.fromEntries(all) as Record<ModelId, ModelState> : null;
  });
  useEffect(() => {
    setMobileDataDownloads(useSettings.getState().voiceMobileData);
    let sub: { remove(): void } | null = null;
    try {
      sub = native().addListener("onDownload", (s) => setStates((was) => {
        if (!was) return was;
        const next = { ...was, [s.model]: s };
        // Changes to a shared dependency (e.g. Whisper) affect every model that depends on its files (Whisper on NPU)
        for (const dep of dependentsOf(s.model)) {
          if (s.status !== was[s.model].status || was[dep].needs === s.model) {
            const refreshed = modelState(dep);
            if (refreshed) next[dep] = refreshed;
          }
        }
        return next;
      }));
    } catch { /* no module */ }
    return () => sub?.remove();
  }, []);
  return states;
}

/** The engine for the chat's mic, following Settings, the models and "Use Hex". */
export function useVoiceEngine(settings: { voiceInput: boolean; voiceEngine: VoiceEngine }): VoiceEngine | null {
  const models = useModelStates();
  const npu = npuSupported();
  // a speech app answers here (Hex, or Android's own): asked once per visit to the chat
  const [hex] = useState(canDictate);
  const [, bump] = useState(0);
  useEffect(() => { const f = () => bump((n) => n + 1); meanwhileFans.add(f); return () => { meanwhileFans.delete(f); }; }, []);
  // no module at all (an older build): no mic of ours
  if (!models && !hex) return null;
  return chooseEngine({ enabled: settings.voiceInput, prefer: settings.voiceEngine, ready: MODELS.filter((m) => models?.[m].status === "ready"), hex, hexMeanwhile, npu });
}

// ─── Hints: the names a dictation may hold ───

/** Whisper's prompt holds 223 tokens (transcribe.cpp); the hints stay well under by a conservative count. */
export const HINT_BUDGET = 200;

/**
 * A conservative token count for Whisper's byte-pair tokenizer (it never says less than Whisper would): each run of
 * letters a token per 3 letters (a capital starts a new run: camelCase splits), each digit and each other symbol one.
 * Spaces ride on the next word.
 */
export function tokensIn(text: string): number {
  let n = 0;
  for (const m of text.matchAll(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d|[^\sA-Za-z\d]/g)) n += /^[A-Za-z]/.test(m[0]) ? Math.ceil(m[0].length / 3) : 1;
  return n;
}

const STOP = new Set("the and for that this with from have will your you are was were what when where which while would could should there their them then than into about after before because just like only also some more most other been being does done here make made over such very want need sure okay yes not can its it's".split(" "));

/**
 * Words from the recent conversation that look like names of files, commands, flags or code (`withSaid.ts`, `--build`,
 * `docker compose`, `AgentScreen`), newest first: what a person dictating to an agent says and Whisper would spell
 * wrong. Plain English words are left out.
 */
export function techWords(texts: string[]): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const text of [...texts].reverse()) {
    const words = text.match(/[~./\w@:+-]*\w[\w./@:+-]*/g) ?? [];
    for (let w of [...words].reverse()) {
      w = w.replace(/^[./:]+|[.:]+$/g, "");
      if (w.length < 3 || w.length > 40 || /^\d+$/.test(w) || /^https?:/.test(w)) continue;
      const tech = /[./_@-]/.test(w) || /[a-z][A-Z]/.test(w) || /\d/.test(w) && /[a-z]/i.test(w) || /^[A-Z]{2,}$/.test(w);
      if (!tech || STOP.has(w.toLowerCase())) continue;
      // a path counts by its last part (Whisper hears "AgentScreen dot tsx", not the folders)
      const leaf = w.includes("/") ? w.split("/").filter(Boolean).pop() ?? w : w;
      const key = leaf.toLowerCase();
      if (leaf.length < 3 || seen.has(key)) continue;
      seen.add(key); out.push(leaf);
    }
  }
  return out;
}

/**
 * Whisper's prompt for one dictation: names it should expect, most important last (over its budget transcribe.cpp
 * keeps the end): words from the recent conversation (newest nearest the end), container and project names (`names`: what
 * the app knows of them, the other agents' folders), the
 * agent's folder, then the machines. Trimmed to HINT_BUDGET tokens, least important first; control-token text
 * (`<|…|>`, which Whisper refuses) never gets in. Empty when there's nothing to hint.
 */
export function buildHints(o: { machines?: string[]; names?: string[]; folder?: string | null; recent?: string[] }): string {
  const clean = (s: string) => s.replace(/<\|?|\|?>/g, "").trim();
  const folder = o.folder ? clean(o.folder).replace(/\/+$/, "") : "";
  const leaf = folder.split("/").filter(Boolean).pop() ?? "";
  // most important first; reversed at the end so it's last in the prompt
  const ranked = [
    ...(o.machines ?? []), leaf, ...(o.names ?? []), ...techWords(o.recent ?? []),
  ].map(clean).filter(Boolean);
  const seen = new Set<string>(), kept: string[] = [];
  let used = 0;
  for (const word of ranked) {
    const key = word.toLowerCase();
    if (seen.has(key)) continue;
    const cost = tokensIn(word) + 1; // and its comma
    if (used + cost > HINT_BUDGET) continue;
    seen.add(key); kept.push(word); used += cost;
  }
  return kept.reverse().join(", ");
}

/** What the conversation's recent rows say, for techWords: the last messages' text and the tools' targets. */
export function recentTexts(messages: any[], last = 16): string[] {
  const out: string[] = [];
  for (const m of messages.slice(-last)) {
    if (typeof m?.text === "string") out.push(m.text.slice(-2000));
    for (const c of m?.calls ?? []) if (typeof c?.d === "string") out.push(c.d);
  }
  return out;
}

// ─── Recording in the box ───

/** A failed dictation's line for the chat's error line, and what it offers. */
export class VoiceError extends Error {
  constructor(readonly code: VoiceErrorCode, message: string) { super(message); }
}

/** The line each failure shows (the chat's error line). */
export const VOICE_LINES: Record<VoiceErrorCode, string> = {
  permission: "harns may not use the microphone.",
  noModel: "The speech model isn't on this phone yet.",
  mic: "The microphone is unavailable. Try again.",
  silent: "Nothing heard.",
  muted: "The phone muted the microphone.",
  memory: "Not enough memory for the speech model. Close other apps and try again.",
  load: "The speech model couldn't load. Delete it in Settings › Voice input and download it again.",
  failed: "Transcription failed. Try again.",
  file: "Transcription failed. Try again.",
  noContext: "Voice input isn't ready yet. Try again.",
};

const voiceError = (e: unknown): VoiceError => {
  const code = (e as { code?: string })?.code as VoiceErrorCode | undefined;
  const message = String((e as Error)?.message ?? e ?? "").replace(/\s+/g, " ").trim();
  // whatever went wrong says so on the line, so a screenshot is enough to tell what happened
  if (!code || !(code in VOICE_LINES)) return new VoiceError("failed", `Transcription failed (${code ?? "no code"}: ${message.slice(-160) || "no message"}). Try again.`);
  if (code !== "failed" && code !== "file") return new VoiceError(code, VOICE_LINES[code]);
  const why = /Transcription failed \(([^)]*)\)/.exec(message)?.[1] ?? (message.slice(-160) || undefined);
  return new VoiceError(code, why ? `Transcription failed (${why}). Try again.` : VOICE_LINES[code]);
};

/** The box's side of on-phone dictation (Composer): start recording, stop (to text) or cancel, and the level. */
export type Recording = {
  start(): Promise<void>;
  /** What the model heard, or null when cancelled meanwhile; throws a VoiceError. */
  stop(): Promise<string | null>;
  cancel(): void;
  /** The level (0..1) and the time recorded (ms), ~20 times a second; returns the unsubscribe. */
  onLevel(fn: (level: number, ms: number) => void): () => void;
};

/** Asks for the microphone (Android's prompt the first time; after "Don't allow" twice, Android answers by itself). */
async function microphone(): Promise<boolean> {
  const perm = PermissionsAndroid.PERMISSIONS.RECORD_AUDIO;
  if (await PermissionsAndroid.check(perm)) return true;
  return (await PermissionsAndroid.request(perm)) === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * On-phone dictation by `model()`, read when recording starts, so a change in Settings counts from the next dictation;
 * `hints()` is read when it stops (the conversation may have moved on meanwhile). Whisper (GPU or NPU) gets the hints
 * in its prompt; nano takes none, so they put its spelling right afterwards.
 */
export function phoneRecording(model: () => ModelId, hints: () => string): Recording {
  return {
    async start() {
      const chosen = model();
      // the model first: no point asking for the microphone to then say there's nothing to listen with
      if (modelState(chosen)?.status !== "ready") throw new VoiceError("noModel", VOICE_LINES.noModel);
      if (!(await microphone())) throw new VoiceError("permission", VOICE_LINES.permission);
      try { await native().start(chosen); } catch (e) { throw voiceError(e); }
    },
    async stop() {
      try {
        const expected = hints();
        const heard = await native().stop(expected || null);
        if (heard == null) return null;
        const said = heard.text.trim();
        if (!said) throw new VoiceError("silent", VOICE_LINES.silent);
        useDictation.getState().heard(heard);
        return heard.model === "nano" ? fixSpelling(said, expected) : said;
      } catch (e) { throw e instanceof VoiceError ? e : voiceError(e); }
    },
    cancel() { try { native().cancel(); } catch { /* nothing recording */ } },
    onLevel(fn) {
      const sub = native().addListener("onLevel", (e) => fn(e.level, e.ms));
      return () => sub.remove();
    },
  };
}

/** Opens harns's page in Android's settings (for the microphone permission). */
export const openSettings = () => background(Linking.openSettings());

/** Starts a model's download (Wi-Fi first, unless mobile data is enabled or requested for this download). */
export function downloadModel(model: ModelId, mobileData = false) {
  try { native().downloadModel(model, mobileData || useSettings.getState().voiceMobileData); } catch { /* no module */ }
}
/** Updates the app-wide mobile-data download setting (resumes waiting downloads when turned on). */
export function setMobileDataDownloads(allow: boolean) { try { native().setMobileDataDownloads(allow); } catch { /* no module */ } }
export async function deleteModel(model: ModelId) { await native().deleteModel(model); }

/** "Cohere nano: 11 s of speech in 1.0 s": the last dictation, for Settings; a GPU fallback or model-load wait is said apart. */
export function dictationLine(d: LastDictation): string {
  const s = (ms: number) => (ms / 1000).toFixed(1);
  const speech = d.audioMs < 9_950 ? s(d.audioMs) : Math.round(d.audioMs / 1000);
  const who = d.fellBack ? `${MODEL_NAMES[d.model]} (fell back to GPU)` : MODEL_NAMES[d.model];
  return `${who}: ${speech} s of speech in ${s(d.ms)} s${d.waitMs >= 100 ? `, after ${s(d.waitMs)} s loading the model` : ""}`;
}

/** "620 MB", "1.2 GB": a size for Settings. */
export function sizeLabel(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1e6))} MB`;
}
