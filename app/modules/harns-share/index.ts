import { requireNativeModule, type EventSubscription } from "expo-modules-core";

/** A file another app shared, copied into harns's cache (`uri`), or why it couldn't be (`error`, e.g. "too large"). */
export type SharedFile = { uri?: string; name: string; mime?: string | null; bytes?: number; error?: string };
export type Shared = { files: SharedFile[]; text: string };

type Native = {
  /** The share waiting since the last take (null when there is none); each share is returned once. */
  take(): Promise<Shared | null>;
  /** A share arrived while harns was running. */
  addListener(event: "onShare", fn: () => void): EventSubscription;
};

/** Android's share sheet into harns. */
export const HarnsShare = requireNativeModule<Native>("HarnsShare");
