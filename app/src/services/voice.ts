import {
  VOICE_LINES as ROAR_VOICE_LINES,
  createRecorder,
  downloadModel as roarDownloadModel,
  openAppSettings,
  useModelStates as useRoarModelStates,
  useVoiceEngine as useRoarVoiceEngine,
  type ModelId,
  type ModelState,
  type Recording,
  type VoiceErrorCode,
} from "roar";
import { background } from "@/services/background";
import { useDictation, useSettings } from "@/stores";
import type { VoiceEngine } from "@/stores/settings";

const ERROR_LINES: Partial<Record<VoiceErrorCode, string>> = {
  permission: "harns may not use the microphone.",
  load: "The speech model couldn't load. Delete it in Settings › Speech to text and download it again.",
};

/** The line each failure shows in the chat's error line. */
export const VOICE_LINES: Record<VoiceErrorCode, string> = { ...ROAR_VOICE_LINES, ...ERROR_LINES };

/** Every model's live download state, synced with the mobile-data setting; null without the native module. */
export function useModelStates(): Record<ModelId, ModelState> | null {
  const allowMobileData = useSettings((s) => s.voiceMobileData);
  return useRoarModelStates({ allowMobileData });
}

/** The engine for the chat's mic, following Settings and syncing the mobile-data preference. */
export function useVoiceEngine(settings: { voiceInput: boolean; voiceEngine: VoiceEngine; voiceMobileData?: boolean }): VoiceEngine | null {
  return useRoarVoiceEngine({
    enabled: settings.voiceInput,
    prefer: settings.voiceEngine,
    allowMobileData: settings.voiceMobileData,
  });
}

/** On-phone dictation wired to harns' error copy and last-dictation store. */
export function phoneRecording(model: () => ModelId, hints: () => string): Recording {
  return createRecorder(model, hints, {
    errorLines: ERROR_LINES,
    onHeard: (heard) => useDictation.getState().heard(heard),
  });
}

/** Opens harns's page in Android's settings (for the microphone permission). */
export const openSettings = () => background(openAppSettings());

/** Starts a model's download (Wi-Fi first, unless mobile data is enabled or requested for this download). */
export function downloadModel(model: ModelId, mobileData = false): void {
  roarDownloadModel(model, mobileData || useSettings.getState().voiceMobileData);
}
