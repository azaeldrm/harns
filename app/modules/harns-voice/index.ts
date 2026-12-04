import { requireNativeModule, type EventSubscription } from "expo-modules-core";

/** The speech model on this phone (Settings › Voice input). */
export type ModelState = {
  /** absent: not downloaded; paused: part of it, from an earlier run; waiting: for Wi-Fi; failed: see `problem`. */
  status: "absent" | "paused" | "waiting" | "downloading" | "ready" | "failed";
  percent: number;
  problem: "connection" | "server" | "space" | null;
  /** Bytes on the phone: the model, or what's downloaded of it. */
  bytes: number;
  /** The whole file's size. */
  size: number;
};

/** Error codes the on-phone engine rejects with (`error.code`). */
export type VoiceErrorCode = "permission" | "noModel" | "mic" | "silent" | "muted" | "memory" | "load" | "failed" | "file";

// ─── BENCHMARK (Settings › Voice input › Voice benchmark; src/services/voice-bench.ts) ───

/** One of the benchmark's extra models (pinned like the main one; downloaded only on request). */
export type BenchModel = {
  id: "q8_0";
  /** The file's name on Hugging Face. */
  file: string;
  size: number;
  bytes: number;
  status: ModelState["status"];
  percent: number;
};

/** A configuration as the native side runs it. engine: which library (cpu = dictation's own). */
export type BenchSpec = { id: string; engine: "cpu" | "i8mm" | "vulkan" | "opencl"; model: "q5_k_m" | "q8_0"; threads: number; gpu: boolean };

/** What one configuration gave: timings (ms), the last run's text, where it ran and how ggml split its graphs. */
export type BenchOutcome =
  | { ok: false; reason: string }
  | { ok: true; loadMs: number; runsMs: number[]; encodeMs: number[]; decodeMs: number[]; text: string | null; device: string; splits: string; status: string; audioMs: number };

type Native = {
  /** Which app answers a speech request here: Hex ("hex"), another speech app ("other"), or none (null). */
  answerer(): "hex" | "other" | null;
  /** Asks for speech and resolves with what was said, or null when it was cancelled or nothing was heard. */
  listen(): Promise<string | null>;

  /** On this phone: opens the microphone and records (onLevel ~20 times a second) until stop or cancel; 1 minute at most. */
  start(): Promise<void>;
  /** Stops recording and resolves with what Whisper heard, `hints` in its prompt; null when cancelled meanwhile. */
  stop(hints: string | null): Promise<string | null>;
  /** Drops the recording, or stops the transcription under way. */
  cancel(): void;
  modelState(): ModelState;
  /** Starts or resumes the model download (Wi-Fi first; `mobileData` to use mobile data too); progress as onDownload. */
  downloadModel(mobileData?: boolean): void;
  deleteModel(): Promise<void>;
  /**
   * Test and benchmark hook: transcribes a 16 kHz mono WAV (16-bit PCM or 32-bit float) at `path` through the same
   * engine. `ms` is the transcription alone, `loadMs` the model's load (once per run of the app).
   */
  transcribeFile(path: string, hints: string | null): Promise<{ text: string | null; ms: number; loadMs: number; audioMs: number }>;
  addListener(event: "onLevel", fn: (e: { level: number; ms: number }) => void): EventSubscription;
  addListener(event: "onDownload", fn: (e: ModelState) => void): EventSubscription;

  // BENCHMARK
  benchmarkModels(): BenchModel[];
  /** Downloads the benchmark's extra models (Wi-Fi first, as the main one); progress as onBenchmarkModels. */
  downloadBenchmarkModels(mobileData?: boolean): void;
  deleteBenchmarkModels(): Promise<void>;
  /** Runs one configuration: its model's load, `warmups` untimed runs and `runs` timed ones over the bundled clip.
   * Never rejects for a configuration that can't run: ok false and why. */
  benchmarkRun(spec: BenchSpec, warmups: number, runs: number): Promise<BenchOutcome>;
  /** Stops the configuration under way (it resolves with ok false, "stopped"). */
  benchmarkStop(): void;
  /** Configurations that were running when the app last closed mid-run (most likely they crashed it). */
  benchmarkCrashed(): string[];
  benchmarkForgetCrashes(): void;
  addListener(event: "onBenchmarkModels", fn: (e: { models: BenchModel[] }) => void): EventSubscription;
};

/**
 * Speech to text: on this phone (Whisper large-v3-turbo through transcribe.cpp, once its model is downloaded), or by the
 * phone's speech app (Hex's voice bar when Hex answers speech requests, else Android's default).
 */
export const HarnsVoice = requireNativeModule<Native>("HarnsVoice");
