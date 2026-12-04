import { requireNativeModule } from "expo-modules-core";

type Native = {
  /** Which app answers a speech request here: Hex ("hex"), another speech app ("other"), or none (null). */
  answerer(): "hex" | "other" | null;
  /** Asks for speech and resolves with what was said, or null when it was cancelled or nothing was heard. */
  listen(): Promise<string | null>;
};

/** Speech to text by the phone's speech app: Hex's voice bar when Hex answers speech requests, else Android's default. */
export const HarnsVoice = requireNativeModule<Native>("HarnsVoice");
