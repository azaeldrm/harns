/**
 * Work nobody waits for (a tap's send, a refresh on a timer, a native call that returns a promise), started so that a
 * failure isn't lost: it's reported with its stack instead of becoming an unhandled rejection, which a release build
 * drops without a word. The one way the app leaves a promise unawaited (lint: no-floating-promises with ignoreVoid
 * off). A failure the person should see is caught where it happens and shown there instead.
 */
export function background(work: unknown): void {
  Promise.resolve(work).catch((e: unknown) => console.warn("harns: background work failed:", e));
}
