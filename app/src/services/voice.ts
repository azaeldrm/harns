// loaded when first used, so the composer (which only needs withSaid) never fails on a build without the module
const native = (): typeof import("harns-voice").HarnsVoice => require("harns-voice").HarnsVoice;

/** Whether a speech app answers here (Hex, or Android's own), so the composer offers its mic. */
export function canDictate(): boolean {
  try { return native().answerer() != null; } catch { return false; }
}

/**
 * What was said, by the phone's speech app: Hex's voice bar over harns when Hex answers speech requests, else Android's
 * default (harns records nothing itself). Null when it was cancelled or nothing was heard; throws with a line to show.
 */
export async function dictate(): Promise<string | null> {
  try {
    const said = await native().listen();
    return said?.trim() || null;
  } catch (e) {
    throw new Error((e as { code?: string })?.code === "none"
      ? "No speech app answers here. In Hex, turn on Labs › Keyboard › Answer apps' speech requests."
      : "Couldn't start voice input.");
  }
}

/** The box's text with what was said added: alone in an empty box, else after what's there with a space. */
export function withSaid(text: string, said: string): string {
  return !text ? said : /\s$/.test(text) ? text + said : `${text} ${said}`;
}
