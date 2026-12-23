import { requireNativeModule, type EventSubscription } from "expo-modules-core";

/** A call from Hoxus: `args` is its JSON argument as sent, `timeoutMs` what is left before it is told "timeout". */
export type BridgeCall = { id: string; method: string; args: string; timeoutMs: number };
/** SHA-256 fingerprints (lowercase hex): the certificate the installed Hoxus is signed with, and the one allowed in. */
export type BridgeAccess = { installed: string | null; pinned: string | null };
/** Error codes thrown by the native side (`error.code`). */
export type BridgeErrorCode = "not_installed" | "no_context";

type Native = {
  /** From now on calls arrive as onCall, those that waited for JS to start first. */
  listen(): void;
  /** Answers call `id` with the whole JSON envelope; one that already timed out is ignored. */
  respond(id: string, json: string): void;
  /** From now on `dumpsys` asks for harns's state as onDump (src/services/state-dump.ts). */
  listenForDumps(): void;
  respondToDump(id: string, json: string): void;
  /** Starts the headless task "HarnsBridge", which keeps JS timers running in the background until its promise ends. */
  hold(): void;
  access(): BridgeAccess;
  /** Pins the certificate of the Hoxus that is installed now; throws `not_installed` without one. */
  allow(): BridgeAccess;
  /** Forgets the pinned certificate: every call is refused again. */
  revoke(): BridgeAccess;
  addListener(event: "onCall", fn: (e: BridgeCall) => void): EventSubscription;
  addListener(event: "onDump", fn: (e: { id: string }) => void): EventSubscription;
};

/** The content provider Hoxus Android calls harns through, and who may. */
export const HarnsBridge = requireNativeModule<Native>("HarnsBridge");
