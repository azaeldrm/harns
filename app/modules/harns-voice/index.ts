import { requireNativeModule, type EventSubscription } from "expo-modules-core";

/** The speech models harns offers: Whisper large-v3-turbo (GPU, or with its encoder on the NPU), Whisper small (CPU),
 * Cohere Transcribe 2.0-nano (CPU), and experimental Cohere Transcribe 2.0 (2B) on the NPU in a build made with a model
 * host, all through transcribe.cpp (ModelPin.kt). */
export type ModelId = "whisper" | "whisperNpu" | "whisperSmall" | "nano" | "cohere2bNpu";

/** A speech model on this phone (Settings › Speech to text). */
export type ModelState = {
  model: ModelId;
  /** absent: not downloaded; needs: own files are installed, missing shared model (`needs`); update: shared files kept from an earlier pin, needs small new files (`size`); paused: part of it, from an earlier run; waiting: for Wi-Fi; preparing: compiling for this phone; failed: see `problem`. */
  status: "absent" | "needs" | "update" | "paused" | "waiting" | "downloading" | "preparing" | "ready" | "failed";
  percent: number;
  problem: "connection" | "server" | "space" | "unavailable" | "compile" | null;
  /** Optional status detail (e.g. "Not prepared for this phone yet", or why preparing failed). */
  detail?: string | null;
  /** Shared model whose files this model also needs and are missing (e.g. "whisper" for whisperNpu). */
  needs?: ModelId | null;
  /** Bytes on the phone: the model (or encoder when `needs`), or what's downloaded of it. */
  bytes: number;
  /** The whole download's size (for whisperNpu when `absent`, includes Whisper's file; when `needs`, the missing shared file's remaining size; for cohere2bNpu, includes its decoder GGUF). */
  size: number;
};

/** What a dictation gave: the text, its model, how long the speech lasts, the time the model took (`waitMs`: what it
 * first waited for the model to load), `fellBack` (true when an NPU dictation ran without the NPU model), where it ran
 * (`processor`), and `fallbackModel` (the model that rescued a decoder-only NPU dictation, e.g. "whisper"). */
export type Heard = { text: string; model: ModelId; audioMs: number; ms: number; waitMs: number; fellBack: boolean; processor: "CPU" | "GPU" | "NPU"; fallbackModel?: ModelId | null };

/** Error codes the on-phone engine rejects with (`error.code`). */
export type VoiceErrorCode = "permission" | "noModel" | "mic" | "silent" | "muted" | "memory" | "load" | "npu" | "failed" | "file" | "noContext";

type Native = {
  /** Whether this phone has the NPU Whisper on NPU is built for (Snapdragon 8 Gen 3 / SM8650, arm64). */
  npuSupported(): boolean;
  /** Whether this build was given a host for Cohere 2B's files; without one the app doesn't offer it. */
  cohereHosted(): boolean;

  /** Whether Whisper can run on this phone's GPU (ggml's Adreno or Intel kernels); false on a Mali phone, which runs
   * dictation on the CPU directly. */
  gpuSupported(): boolean;

  /** On this phone: opens the microphone and records for `model` (onLevel ~20 times a second) until stop or cancel;
   * 1 minute at most. Finished stretches are transcribed in the background with `hints` while the person speaks. */
  start(model: ModelId, hints: string | null): Promise<void>;
  /** Stops recording and resolves with what the model heard, `hints` in Whisper's prompt; null when cancelled meanwhile. */
  stop(hints: string | null): Promise<Heard | null>;
  /** Drops the recording, or stops the transcription under way. */
  cancel(): void;
  modelState(model: ModelId): ModelState;
  /** Starts or resumes a model's download (Wi-Fi first; `mobileData` to use mobile data too); progress as onDownload. */
  downloadModel(model: ModelId, mobileData?: boolean): void;
  /** Whether model downloads may use mobile data without asking; turning it on resumes downloads waiting for Wi-Fi. */
  setMobileDataDownloads(allow: boolean): void;
  /** Deletes a model's files or partial download (for whisperNpu, only the NPU encoder files: Whisper's file stays;
   * for cohere2bNpu, the encoder, backing decoder GGUF and cached QNN context binaries). */
  deleteModel(model: ModelId): Promise<void>;
  /**
   * Test hook: transcribes a 16 kHz mono WAV (16-bit PCM or 32-bit float) at `path` through `model` in
   * the same engine. `ms` is the transcription alone, `loadMs` the model's last load.
   */
  transcribeFile(model: ModelId, path: string, hints: string | null): Promise<{ text: string | null; ms: number; loadMs: number; audioMs: number }>;
  addListener(event: "onLevel", fn: (e: { level: number; ms: number }) => void): EventSubscription;
  addListener(event: "onDownload", fn: (e: ModelState) => void): EventSubscription;

};

/**
 * On-phone speech to text: [ModelId]'s models through transcribe.cpp, once downloaded.
 */
export const HarnsVoice = requireNativeModule<Native>("HarnsVoice");
