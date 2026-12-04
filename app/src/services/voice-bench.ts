/**
 * BENCHMARK: the voice benchmark (Settings › Voice input › Voice benchmark). Which configurations it runs, in what
 * order, and how their results read on screen and on the clipboard. Pure, apart from `runBenchmark`, which drives the
 * native side one configuration at a time. Dictation never uses any of this; once the owner's results pick a winner,
 * that configuration becomes the default and this file goes.
 */
import type { BenchOutcome, BenchSpec } from "harns-voice";
import type { Backing } from "@/storage/backing";

/** A configuration: what the native side runs, its label, or why it can't run at all in this build. */
export type BenchConfig = BenchSpec & { label: string; unavailable?: string };

/** What the clip says (President Kennedy, 1961), to score each configuration's text. */
export const BENCH_REFERENCE = "And so my fellow Americans, ask not what your country can do for you, ask what you can do for your country.";

export const WARMUPS = 1;
export const RUNS = 3;

const MODEL_LABEL: Record<BenchSpec["model"], string> = { q5_k_m: "Q5_K_M", q8_0: "Q8_0" };
const ENGINE_LABEL: Record<BenchSpec["engine"], string> = { cpu: "CPU", i8mm: "CPU i8mm", vulkan: "GPU Vulkan", opencl: "GPU OpenCL" };

function config(engine: BenchSpec["engine"], model: BenchSpec["model"], threads: number, extra: Partial<BenchConfig> = {}): BenchConfig {
  const gpu = engine === "vulkan" || engine === "opencl";
  return {
    id: `${engine}-${model}-${threads}t`, engine, model, threads, gpu,
    label: `${ENGINE_LABEL[engine]} · ${MODEL_LABEL[model]} · ${threads} threads`,
    ...extra,
  };
}

/**
 * Every configuration, in the order they run: the CPU first (today's first, the baseline), then the GPU, which is
 * likelier to take the app down with it (a configuration that did is skipped the next time). Last, the two this build
 * can't run, so the table says why.
 */
export const BENCH_CONFIGS: BenchConfig[] = [
  config("cpu", "q5_k_m", 6, { label: "CPU · Q5_K_M · 6 threads (today)" }),
  config("cpu", "q5_k_m", 4),
  config("cpu", "q5_k_m", 8),
  config("i8mm", "q5_k_m", 6),
  config("cpu", "q8_0", 6),
  config("i8mm", "q8_0", 6),
  config("vulkan", "q5_k_m", 6),
  config("vulkan", "q8_0", 6),
  config("opencl", "q5_k_m", 6),
  config("opencl", "q8_0", 6),
  { ...config("i8mm", "q5_k_m", 6), id: "i8mm-q4_0", label: "CPU i8mm · Q4_0", unavailable: "no public Q4_0 file of large-v3-turbo" },
  { ...config("cpu", "q5_k_m", 6), id: "npu-hexagon", label: "NPU Hexagon", unavailable: "not built: ggml-hexagon needs Qualcomm's Hexagon SDK" },
];

/** One configuration's line in the table. */
export type BenchRow =
  | { config: BenchConfig; ok: false; reason: string }
  | {
    config: BenchConfig; ok: true; loadMs: number; medianMs: number; rtf: number; encodeMs: number; decodeMs: number;
    runsMs: number[]; text: string; wer: number; device: string; splits: string;
  };

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Real-time factor: time to transcribe over the audio's length (below 1 is faster than real time). */
export function realTimeFactor(ms: number, audioMs: number): number {
  return audioMs > 0 ? ms / audioMs : NaN;
}

const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}'\s]/gu, " ").split(/\s+/).filter(Boolean);

/** Word error rate of `heard` against `reference`: word edits (substitutions, insertions, deletions) over the
 * reference's words, case and punctuation aside. */
export function wordErrorRate(reference: string, heard: string): number {
  const r = words(reference), h = words(heard);
  if (!r.length) return h.length ? 1 : 0;
  let prev = Array.from({ length: h.length + 1 }, (_, j) => j);
  for (let i = 1; i <= r.length; i++) {
    const cur = [i];
    for (let j = 1; j <= h.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (r[i - 1] === h[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[h.length] / r.length;
}

/** A configuration's row from what the native side said. */
export function toRow(config: BenchConfig, o: BenchOutcome): BenchRow {
  if (!o.ok) return { config, ok: false, reason: o.reason };
  const medianMs = median(o.runsMs);
  const text = o.text ?? "";
  return {
    config, ok: true, loadMs: o.loadMs, medianMs, rtf: realTimeFactor(medianMs, o.audioMs), encodeMs: median(o.encodeMs),
    decodeMs: median(o.decodeMs), runsMs: o.runsMs, text, wer: wordErrorRate(BENCH_REFERENCE, text), device: o.device, splits: o.splits,
  };
}

/** Whether ggml ran some of a GPU configuration's graph on the CPU: any CPU split beside the GPU's. */
export function cpuFallback(row: BenchRow): boolean | null {
  if (!row.ok || !row.config.gpu || !row.splits) return null;
  return /\bCPU\b/.test(row.splits);
}

const ms = (n: number) => (Number.isFinite(n) ? String(Math.round(n)) : "—");
export const formatRtf = (n: number) => (Number.isFinite(n) ? n.toFixed(2) : "—");
export const formatWer = (n: number) => (Number.isFinite(n) ? `${Math.round(n * 100)}%` : "—");

/** The row's numbers as the screen shows them: load ms, median ms, RTF; or "unavailable: why". */
export function rowCells(row: BenchRow): { load: string; median: string; rtf: string } | { unavailable: string } {
  if (!row.ok) return { unavailable: `unavailable: ${row.reason}` };
  return { load: ms(row.loadMs), median: ms(row.medianMs), rtf: formatRtf(row.rtf) };
}

/** Where it ran and how ggml split the work, for the detail line. */
export function whereLine(row: BenchRow): string {
  if (!row.ok) return "";
  const parts = [`enc ${ms(row.encodeMs)} · dec ${ms(row.decodeMs)} ms`, `WER ${formatWer(row.wer)}`];
  if (row.device) parts.push(row.device);
  const fallback = cpuFallback(row);
  if (fallback != null) parts.push(fallback ? `some ops on the CPU (splits: ${row.splits})` : `all on the GPU (splits: ${row.splits})`);
  return parts.join(" · ");
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\s+/g, " ");

/** The results as a Markdown table for the clipboard, with what the phone and build were. */
export function resultsText(rows: BenchRow[], about: { phone?: string; build?: string; when?: string } = {}): string {
  const machine = [about.phone, about.build].filter(Boolean).join(" · ");
  const head = [
    `harns voice benchmark${about.when ? ` (${about.when})` : ""}`,
    ...(machine ? [machine] : []),
    `Clip: 11 s, ${WARMUPS} warm-up + ${RUNS} timed runs each; RTF = median / audio length; WER against the reference.`,
    "",
    "| Configuration | Load ms | Median ms | RTF | Enc ms | Dec ms | WER | Runs ms | Where | Splits | Text |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  ];
  const lines = rows.map((r) => r.ok
    ? `| ${cell(r.config.label)} | ${ms(r.loadMs)} | ${ms(r.medianMs)} | ${formatRtf(r.rtf)} | ${ms(r.encodeMs)} | ${ms(r.decodeMs)} | ${formatWer(r.wer)} | ${r.runsMs.map(ms).join(", ")} | ${cell(r.device || "—")} | ${cell(r.splits || "—")} | ${cell(r.text)} |`
    : `| ${cell(r.config.label)} | unavailable: ${cell(r.reason)} | | | | | | | | | |`);
  return [...head, ...lines].join("\n");
}

/** Where finished rows are kept (MMKV), so a run after a crash or a stop only runs what's missing. */
export const KEPT_KEY = "voice-bench.rows";

/** The rows kept from earlier runs, by configuration id: only finished ones, re-attached to today's configurations
 * (a configuration no longer in the list is dropped). */
export function loadKept(store: Backing, configs: BenchConfig[] = BENCH_CONFIGS): Record<string, BenchRow> {
  let saved: unknown;
  try { saved = JSON.parse(store.getString(KEPT_KEY) ?? "{}"); } catch { return {}; }
  const kept: Record<string, BenchRow> = {};
  if (!saved || typeof saved !== "object") return kept;
  for (const c of configs) {
    const r = (saved as Record<string, any>)[c.id];
    if (r && r.ok === true && Array.isArray(r.runsMs)) kept[c.id] = { ...r, config: c };
  }
  return kept;
}

/** Keeps one finished row (rows that didn't run aren't kept: the next run tries them). */
export function keepRow(store: Backing, row: BenchRow) {
  if (!row.ok) return;
  let saved: Record<string, unknown> = {};
  try { saved = JSON.parse(store.getString(KEPT_KEY) ?? "{}") ?? {}; } catch { /* start over */ }
  const { config, ...rest } = row;
  saved[config.id] = rest;
  store.set(KEPT_KEY, JSON.stringify(saved));
}

export function forgetKept(store: Backing) { store.remove(KEPT_KEY); store.set(SEEDED_KEY, "1"); }

const SEEDED_KEY = "voice-bench.seeded";
const HEARD = "And so, my fellow Americans, ask not what your country can do for you, ask what you can do for your country.";
/** The first run on the owner's S24 Ultra (b9cdf9b, 2026-12-04), read off its screenshot: it ended before rows were
 * kept, so these stand in for them once (each with its median as its only run). */
const EARLIER: [id: string, loadMs: number, medianMs: number, encodeMs: number, decodeMs: number][] = [
  ["cpu-q5_k_m-6t", 53, 58906, 55763, 3316],
  ["cpu-q5_k_m-4t", 57, 39720, 38093, 1488],
  ["cpu-q5_k_m-8t", 60, 24699, 23417, 1412],
  ["i8mm-q5_k_m-6t", 61, 25076, 23250, 1074],
  ["cpu-q8_0-6t", 59, 15862, 15183, 641],
];

/** Keeps the first run's rows once, unless rows are kept already or the owner started over. */
export function seedEarlier(store: Backing, configs: BenchConfig[] = BENCH_CONFIGS) {
  if (store.getString(SEEDED_KEY) || store.getString(KEPT_KEY)) return;
  for (const [id, loadMs, medianMs, encodeMs, decodeMs] of EARLIER) {
    const config = configs.find((c) => c.id === id);
    if (!config) continue;
    keepRow(store, { config, ok: true, loadMs, medianMs, rtf: realTimeFactor(medianMs, 11_000), encodeMs, decodeMs, runsMs: [medianMs],
      text: HEARD, wer: 0, device: "CPU (earlier run)", splits: "" });
  }
  store.set(SEEDED_KEY, "1");
}

type BenchNative = {
  benchmarkRun(spec: BenchSpec, warmups: number, runs: number): Promise<BenchOutcome>;
  benchmarkCrashed(): string[];
};

/**
 * Runs `configs` one after another through `native` and tells `onRow` each row as it's done (`onStart` before each).
 * Configurations this build can't run, and those that took the app down last time, become rows without running; those
 * in `kept` (finished in an earlier run) come back as they were. Stops between configurations once `stopped()` says so.
 */
export async function runBenchmark(o: {
  native: BenchNative; configs?: BenchConfig[]; onStart?: (c: BenchConfig, index: number, total: number) => void;
  onRow: (row: BenchRow) => void; stopped?: () => boolean; kept?: Record<string, BenchRow>;
}): Promise<BenchRow[]> {
  const configs = o.configs ?? BENCH_CONFIGS;
  let crashed: string[] = [];
  try { crashed = o.native.benchmarkCrashed(); } catch { /* an older build: none known */ }
  const rows: BenchRow[] = [];
  for (const [i, c] of configs.entries()) {
    if (o.stopped?.()) break;
    let row: BenchRow;
    if (o.kept?.[c.id]) row = o.kept[c.id];
    else if (c.unavailable) row = { config: c, ok: false, reason: c.unavailable };
    else if (crashed.includes(c.id)) row = { config: c, ok: false, reason: "the app closed while it ran last time (skipped; Retry skipped runs it again)" };
    else {
      o.onStart?.(c, i, configs.length);
      try {
        row = toRow(c, await o.native.benchmarkRun({ id: c.id, engine: c.engine, model: c.model, threads: c.threads, gpu: c.gpu }, WARMUPS, RUNS));
      } catch (e) {
        row = { config: c, ok: false, reason: (e as Error)?.message || "failed" };
      }
    }
    rows.push(row);
    o.onRow(row);
  }
  return rows;
}
