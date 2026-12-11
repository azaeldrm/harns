import { useEffect, useRef, useState } from "react";

/**
 * `value`, changing at most once per `ms` while `enabled` (for E Ink, where each change repaints the screen): the
 * mount's value at once, the first change after a quiet spell at once, later ones held, always ending on the latest.
 * Off, it is `value` itself. Give it a stable value (a string, a store's or a memo's object): a new object on every
 * render counts as a change every time.
 */
export function useThrottled<T>(value: T, ms: number, enabled: boolean): T {
  const [held, setHeld] = useState({ value, enabled });
  // switched on or off: start from the value there is now, never from what was held the last time it was on
  if (held.enabled !== enabled) setHeld({ value, enabled });
  const latest = useRef(value);
  const drawn = useRef(value);
  const changedAt = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    latest.current = value;
    if (!enabled) { drawn.current = value; return; }
    if (timer.current || Object.is(value, drawn.current)) return; // a pending change takes the latest value
    const show = () => {
      timer.current = null;
      if (Object.is(latest.current, drawn.current)) return;
      drawn.current = latest.current;
      changedAt.current = Date.now();
      setHeld({ value: latest.current, enabled: true });
    };
    const wait = changedAt.current + ms - Date.now();
    if (wait > 0) timer.current = setTimeout(show, wait);
    else show();
  }, [value, ms, enabled]);

  // switched off or gone: nothing stays pending
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, [enabled]);

  return enabled ? held.value : value;
}
