import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { FlatList } from "react-native";

/** The desktop's glide (agent-chat/paging.js): how far a press goes, how long before a held key goes on, and how fast then. */
const STEP = 72, HOLD_MS = 160, SPEED = 1.5;

/**
 * Scrolls the conversation by a few lines, going on while the key is held. `glide(1)` is towards older messages: the list
 * is upside down, so its offset grows that way. `scrolled` keeps where the list is, for whoever scrolled it.
 */
export function useGlide(list: RefObject<FlatList | null>): { glide(dir: 1 | -1): void; endGlide(): void; scrolled(y: number, end: number): void } {
  const at = useRef({ y: 0, end: 0 });
  const held = useRef<{ timer?: ReturnType<typeof setTimeout>; frame?: number }>({});
  const endGlide = useCallback(() => {
    clearTimeout(held.current.timer);
    if (held.current.frame !== undefined) cancelAnimationFrame(held.current.frame);
    held.current = {};
  }, []);
  useEffect(() => endGlide, [endGlide]);
  const glide = useCallback((dir: 1 | -1) => {
    endGlide();
    // a press may be the list's first scroll, before its end is known: Android stops it there; what's held goes by the end
    let y = Math.max(0, at.current.y + dir * STEP);
    list.current?.scrollToOffset({ offset: y, animated: true });
    held.current.timer = setTimeout(() => {
      let last = Date.now();
      const on = () => {
        const now = Date.now(), next = Math.max(0, Math.min(at.current.end, y + dir * SPEED * (now - last)));
        last = now;
        if (next !== y) list.current?.scrollToOffset({ offset: next, animated: false });
        y = next;
        held.current.frame = requestAnimationFrame(on);
      };
      held.current.frame = requestAnimationFrame(on);
    }, HOLD_MS);
  }, [endGlide, list]);
  const scrolled = useCallback((y: number, end: number) => { at.current = { y, end }; }, []);
  return { glide, endGlide, scrolled };
}
