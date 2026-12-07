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
export type VoiceErrorCode = "permission" | "noModel" | "mic" | "silent" | "muted" | "memory" | "load" | "failed" | "file" | "noContext";

/** What listen() rejects with: harns isn't on screen, a request is already open, or no speech app answers. */
export type ListenErrorCode = "noActivity" | "busy" | "none" | "noContext";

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
   * Test hook: transcribes a 16 kHz mono WAV (16-bit PCM or 32-bit float) at `path` through the same
   * engine. `ms` is the transcription alone, `loadMs` the model's load (once per run of the app).
   */
  transcribeFile(path: string, hints: string | null): Promise<{ text: string | null; ms: number; loadMs: number; audioMs: number }>;
  addListener(event: "onLevel", fn: (e: { level: number; ms: number }) => void): EventSubscription;
  addListener(event: "onDownload", fn: (e: ModelState) => void): EventSubscription;

};

/**
 * Speech to text: on this phone (Whisper large-v3-turbo through transcribe.cpp, once its model is downloaded), or by the
 * phone's speech app (Hex's voice bar when Hex answers speech requests, else Android's default).
 */
export const HarnsVoice = requireNativeModule<Native>("HarnsVoice");
