import { requireNativeModule, type EventSubscription } from "expo-modules-core";

/** The speech models harns offers: Whisper large-v3-turbo and Cohere Transcribe 2.0-nano (ModelPin.kt). */
export type ModelId = "whisper" | "nano";

/** A speech model on this phone (Settings › Voice input). */
export type ModelState = {
  model: ModelId;
  /** absent: not downloaded; paused: part of it, from an earlier run; waiting: for Wi-Fi; failed: see `problem`. */
  status: "absent" | "paused" | "waiting" | "downloading" | "ready" | "failed";
  percent: number;
  problem: "connection" | "server" | "space" | null;
  /** Bytes on the phone: the model, or what's downloaded of it. */
  bytes: number;
  /** The whole file's size. */
  size: number;
};

/** What a dictation gave: the text, its model, how long the speech lasts, and the time the model took (`waitMs`: what it
 * first waited for the model to load). */
export type Heard = { text: string; model: ModelId; audioMs: number; ms: number; waitMs: number };

/** Error codes the on-phone engine rejects with (`error.code`). */
export type VoiceErrorCode = "permission" | "noModel" | "mic" | "silent" | "muted" | "memory" | "load" | "failed" | "file" | "noContext";

/** What listen() rejects with: harns isn't on screen, a request is already open, or no speech app answers. */
export type ListenErrorCode = "noActivity" | "busy" | "none" | "noContext";

type Native = {
  /** Which app answers a speech request here: Hex ("hex"), another speech app ("other"), or none (null). */
  answerer(): "hex" | "other" | null;
  /** Asks for speech and resolves with what was said, or null when it was cancelled or nothing was heard. */
  listen(): Promise<string | null>;

  /** On this phone: opens the microphone and records for `model` (onLevel ~20 times a second) until stop or cancel; 1 minute at most. */
  start(model: ModelId): Promise<void>;
  /** Stops recording and resolves with what the model heard, `hints` in Whisper's prompt; null when cancelled meanwhile. */
  stop(hints: string | null): Promise<Heard | null>;
  /** Drops the recording, or stops the transcription under way. */
  cancel(): void;
  modelState(model: ModelId): ModelState;
  /** Starts or resumes a model's download (Wi-Fi first; `mobileData` to use mobile data too); progress as onDownload. */
  downloadModel(model: ModelId, mobileData?: boolean): void;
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
 * Speech to text: on this phone (Whisper or Cohere nano through transcribe.cpp, once downloaded), or by the
 * phone's speech app (Hex's voice bar when Hex answers speech requests, else Android's default).
 */
export const HarnsVoice = requireNativeModule<Native>("HarnsVoice");
