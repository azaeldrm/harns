import { router, useFocusEffect } from "expo-router";
import { HarnsKeys } from "harns-keys";
import { useCallback, useEffect, useRef } from "react";
import { KEY_TABLE, type Key, type Need } from "./key-table";

/** What a screen does with a key: true when it did something, false to leave it to what's under it. */
export type OnKey = (key: Key) => boolean;

/** Those on screen now, a screen's own parts before it. */
const takers: OnKey[] = [];

/** One key or swipe: the front taker that wants it, else Esc and the swipe go back, and never out of harns. */
export function pressed(key: Key): void {
  for (const take of [...takers]) if (take(key)) return;
  if ((key === "escape" || key === "swipe") && router.canGoBack()) HarnsKeys.back();
}

/** Starts taking a hardware keyboard's keys and a touchpad's swipe. */
export function startKeys(): () => void {
  const sub = HarnsKeys.addListener("onKey", (e) => pressed(e.key as Key));
  HarnsKeys.start(KEY_TABLE);
  return () => sub.remove();
}

/** `onKey` gets the keys while its screen is in front, a `part` of the screen before the screen itself. */
export function useKeys(onKey: OnKey, part = false): void {
  const latest = useRef(onKey);
  latest.current = onKey;
  useFocusEffect(useCallback(() => {
    const take: OnKey = (key) => latest.current(key);
    if (part) takers.unshift(take); else takers.push(take);
    return () => { takers.splice(takers.indexOf(take), 1); };
  }, [part]));
}

const wanting = new Map<Need, Set<object>>();

/** `who` wants these keys or no longer does: they're taken while anyone wants them, so one screen leaving late can't end another's. */
function want(what: Need, who: object, on: boolean): void {
  const all = wanting.get(what) ?? new Set();
  wanting.set(what, all);
  const was = all.size > 0;
  if (on) all.add(who); else all.delete(who);
  if (was !== all.size > 0) HarnsKeys.take(what, all.size > 0);
}

/** Takes these keys while `on` and the screen is in front. */
export function useTaking(what: Need, on: boolean): void {
  useFocusEffect(useCallback(() => {
    if (!on) return;
    const me = {};
    want(what, me, true);
    return () => want(what, me, false);
  }, [what, on]));
}

/** For a text box Enter sends from: call it as the box gets the focus and loses it. */
export function useTakingEnter(): (focused: boolean) => void {
  const me = useRef({}).current;
  useEffect(() => () => want("box", me, false), [me]);
  return useCallback((focused: boolean) => want("box", me, focused), [me]);
}

/** Runs `ready` as the screen comes to the front with a hardware keyboard there, and when one is connected meanwhile. */
export function useKeyboardReady(ready: () => void): void {
  const latest = useRef(ready);
  latest.current = ready;
  useFocusEffect(useCallback(() => {
    if (HarnsKeys.hasKeyboard()) latest.current();
    const sub = HarnsKeys.addListener("onKeyboard", () => latest.current());
    return () => sub.remove();
  }, []));
}
