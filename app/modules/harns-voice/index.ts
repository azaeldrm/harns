import { requireNativeModule, type EventSubscription } from "expo-modules-core";

/** The speech models harns offers: Whisper large-v3-turbo (GPU, or with its encoder on the NPU) and Cohere Transcribe 2.0-nano (ModelPin.kt). */
export type ModelId = "whisper" | "nano" | "whisperNpu";

/** A speech model on this phone (Settings › Speech to text). */
export type ModelState = {
  model: ModelId;
  /** absent: not downloaded; needs: own files are installed, missing shared model (`needs`); paused: part of it, from an earlier run; waiting: for Wi-Fi; failed: see `problem`. */
  status: "absent" | "needs" | "paused" | "waiting" | "downloading" | "ready" | "failed";
  percent: number;
  problem: "connection" | "server" | "space" | "unavailable" | null;
  /** Shared model whose files this model also needs and are missing (e.g. "whisper" for whisperNpu). */
  needs?: ModelId | null;
  /** Bytes on the phone: the model (or encoder when `needs`), or what's downloaded of it. */
  bytes: number;
  /** The whole download's size (for whisperNpu when `absent`, includes Whisper's file; when `needs`, the missing shared file's remaining size). */
  size: number;
};

/** What a dictation gave: the text, its model, how long the speech lasts, the time the model took (`waitMs`: what it
 * first waited for the model to load), and `fellBack` (true when a whisperNpu dictation ran on the GPU instead). */
export type Heard = { text: string; model: ModelId; audioMs: number; ms: number; waitMs: number; fellBack: boolean };

/** Error codes the on-phone engine rejects with (`error.code`). */
export type VoiceErrorCode = "permission" | "noModel" | "mic" | "silent" | "muted" | "memory" | "load" | "failed" | "file" | "noContext";

/** What listen() rejects with: harns isn't on screen, a request is already open, or no speech app answers. */
export type ListenErrorCode = "noActivity" | "busy" | "none" | "noContext";

type Native = {
  /** Which app answers a speech request here: Hex ("hex"), another speech app ("other"), or none (null). */
  answerer(): "hex" | "other" | null;
  /** Asks for speech and resolves with what was said, or null when it was cancelled or nothing was heard. */
  listen(): Promise<string | null>;

  /** Whether this phone has the NPU Whisper on NPU is built for (Snapdragon 8 Gen 3 / SM8650, arm64). */
  npuSupported(): boolean;

  /** On this phone: opens the microphone and records for `model` (onLevel ~20 times a second) until stop or cancel; 1 minute at most. */
  start(model: ModelId): Promise<void>;
  /** Stops recording and resolves with what the model heard, `hints` in Whisper's prompt; null when cancelled meanwhile. */
  stop(hints: string | null): Promise<Heard | null>;
  /** Drops the recording, or stops the transcription under way. */
  cancel(): void;
  modelState(model: ModelId): ModelState;
  /** Starts or resumes a model's download (Wi-Fi first; `mobileData` to use mobile data too); progress as onDownload. */
  downloadModel(model: ModelId, mobileData?: boolean): void;
  /** Whether model downloads may use mobile data without asking; turning it on resumes downloads waiting for Wi-Fi. */
  setMobileDataDownloads(allow: boolean): void;
  /** Deletes a model's files or partial download (for whisperNpu, only the NPU encoder files: Whisper's file stays). */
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
 * Speech to text: on this phone (Whisper, Whisper on the NPU or Cohere nano through transcribe.cpp, once downloaded), or by the
 * phone's speech app (Hex's voice bar when Hex answers speech requests, else Android's default).
 */
export const HarnsVoice = requireNativeModule<Native>("HarnsVoice");
