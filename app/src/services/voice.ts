import { useEffect, useState } from "react";
import { Linking, PermissionsAndroid } from "react-native";
import type { ModelId, ModelState, VoiceErrorCode } from "harns-voice";
import { background } from "@/services/background";
import { fixSpelling } from "@/services/spelling";
import { useDictation, useSettings } from "@/stores";
import type { LastDictation } from "@/stores/dictation";
import type { VoiceEngine } from "@/stores/settings";

// loaded when first used, so the composer (which only needs insertSaid) never fails on a build without the module
const native = (): typeof import("harns-voice").HarnsVoice => require("harns-voice").HarnsVoice;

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
export const MODEL_NAMES: Record<ModelId, string> = { whisper: "Whisper", whisperNpu: "Whisper on NPU", whisperSmall: "Whisper Small", nano: "Cohere Nano", cohere2bNpu: "Cohere 2B on NPU" };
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

/** Whether `engine` can run right now with the installed models. */
export function engineCanRun(engine: VoiceEngine, states: Record<ModelId, ModelState> | null, npu = npuSupported()): boolean {
  const eff = effectiveEngine(engine, npu);
  return states?.[eff]?.status === "ready";
}

/** Next runnable engine when the selected engine is deleted: another ready model if any, else null. */
export function fallbackEngineAfterDelete(deleted: readonly ModelId[], states: Record<ModelId, ModelState>, available: readonly ModelId[]): VoiceEngine | null {
  return available.find((m) => !deleted.includes(m) && states[m].status === "ready") ?? null;
}

/** Whether this phone has the NPU the NPU models are built for; false on a build without the module. */
export function npuSupported(): boolean {
  try { return Boolean(native().npuSupported()); } catch { return false; }
}

/** Whether Whisper can run on this phone's GPU (ggml's Adreno or Intel kernels); false on a Mali phone or a build
 * without the module. */
export function gpuSupported(): boolean {
  try { return Boolean(native().gpuSupported()); } catch { return false; }
}

/** Whether this build was given a host for Cohere 2B's files; false on a build without the module. */
export function cohereHosted(): boolean {
  try { return Boolean(native().cohereHosted()); } catch { return false; }
}

/** The models offered here: the NPU ones on a phone with the NPU, Cohere 2B only with a model host too, the rest
 * everywhere. */
export function offeredModels(npu = npuSupported(), hosted = cohereHosted()): ModelId[] {
  return MODELS.filter((m) => m === "cohere2bNpu" ? npu && hosted : m !== "whisperNpu" || npu);
}

/** A stored choice that isn't offered here maps to Whisper, without overwriting the setting. */
export function effectiveEngine(engine: VoiceEngine, npu = npuSupported(), hosted = cohereHosted()): VoiceEngine {
  return offeredModels(npu, hosted).includes(engine) ? engine : "whisper";
}

/** A speech model's state, or null on a build without the module. */
export function modelState(model: ModelId): ModelState | null {
  try { return native().modelState(model); } catch { return null; }
}

/** Picks Whisper for an upgraded "hex" setting: NPU when supported and downloaded, else GPU. */
export function upgradedVoiceEngine(): VoiceEngine {
  return npuSupported() && modelState("whisperNpu")?.status === "ready" ? "whisperNpu" : "whisper";
}

/** Finishes upgrading a saved "hex" voiceEngine once native model state can be read. */
export function migrateVoiceEngine(store = useSettings): void {
  store.getState().upgradeVoiceEngine(upgradedVoiceEngine);
}

/**
 * Who turns speech into text when the mic is tapped: a model on this phone (harns records in the box), or null (no
 * mic). When the chosen model isn't downloaded yet it is still returned so the tap says it's missing and offers the
 * download. On a phone without NPU support (`npu: false`), NPU models map to "whisper".
 */
export function chooseEngine(o: { enabled: boolean; prefer: VoiceEngine; ready: readonly ModelId[]; npu?: boolean }): VoiceEngine | null {
  if (!o.enabled) return null;
  const npu = o.npu ?? true;
  return effectiveEngine(o.prefer, npu);
}

/** Every model's state, following the downloads (onDownload) while mounted; null on a build without the module. */
export function useModelStates(): Record<ModelId, ModelState> | null {
  const [states, setStates] = useState(() => {
    const all = MODELS.map((m) => [m, modelState(m)] as const);
    return all.every(([, s]) => s) ? Object.fromEntries(all) as Record<ModelId, ModelState> : null;
  });
  useEffect(() => {
    migrateVoiceEngine();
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

/** The engine for the chat's mic, following Settings and the installed models. */
export function useVoiceEngine(settings: { voiceInput: boolean; voiceEngine: VoiceEngine }): VoiceEngine | null {
  const models = useModelStates();
  const npu = npuSupported();
  // no module at all (an older build): no mic of ours
  if (!models) return null;
  return chooseEngine({
    enabled: settings.voiceInput,
    prefer: settings.voiceEngine,
    ready: MODELS.filter((m) => models[m].status === "ready"),
    npu,
  });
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
  load: "The speech model couldn't load. Delete it in Settings › Speech to text and download it again.",
  npu: "Cohere 2B on NPU failed and no other model is downloaded. Your recording was kept; download one in Settings or try again.",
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
 * `hints()` is read at start (for pieces transcribed while talking) and again at stop (for the final piece and spelling
 * fixes, in case the conversation moved on meanwhile). Whisper (GPU or NPU) gets the hints in its prompt, Cohere 2B in
 * its decoder's vocabulary boost; Cohere Nano takes none. What either Cohere model wrote has its spelling put right.
 */
export function phoneRecording(model: () => ModelId, hints: () => string): Recording {
  return {
    async start() {
      const chosen = model();
      // the model first: no point asking for the microphone to then say there's nothing to listen with
      if (modelState(chosen)?.status !== "ready") throw new VoiceError("noModel", VOICE_LINES.noModel);
      if (!(await microphone())) throw new VoiceError("permission", VOICE_LINES.permission);
      try { await native().start(chosen, hints() || null); } catch (e) { throw voiceError(e); }
    },
    async stop() {
      try {
        const expected = hints();
        const heard = await native().stop(expected || null);
        if (heard == null) return null;
        const said = heard.text.trim();
        if (!said) throw new VoiceError("silent", VOICE_LINES.silent);
        useDictation.getState().heard(heard);
        const by = heard.fallbackModel ?? heard.model;
        return by === "nano" || by === "cohere2bNpu" ? fixSpelling(said, expected) : said;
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

/** "Whisper on CPU: 11 s of speech in 1.0 s": the last dictation, for Settings; where it ran, a fallback and a
 * model-load wait are said apart. */
export function dictationLine(d: LastDictation): string {
  const s = (ms: number) => (ms / 1000).toFixed(1);
  const speech = d.audioMs < 9_950 ? s(d.audioMs) : Math.round(d.audioMs / 1000);
  const name = MODEL_NAMES[d.model];
  const fell = d.fallbackModel ? `fell back to ${MODEL_NAMES[d.fallbackModel]}` : "NPU fell back";
  const who = d.fellBack
    ? `${name} (${fell}) on ${d.processor ?? "GPU"}`
    : d.processor === "NPU" ? name : `${name} on ${d.processor ?? "CPU"}`;
  return `${who}: ${speech} s of speech in ${s(d.ms)} s${d.waitMs >= 100 ? `, after ${s(d.waitMs)} s loading the model` : ""}`;
}

/** "8.3 MB", "620 MB", "1.6 GB": a size for Settings. */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1e9) return `${(bytes / 1e9).toFixed(1)} GB`;
  if (bytes > 0 && bytes < 10_000_000) return `${Math.max(0.1, Math.round(bytes / 1e5) / 10).toFixed(1)} MB`;
  return `${Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / 1e6))} MB`;
}
