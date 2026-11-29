import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

/** Whether to animate: false while Android's "Remove animations" (reduce motion) is on, following it as it changes. */
export function useMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled().then((r) => live && setReduced(r)).catch(() => {});
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduced);
    return () => { live = false; sub.remove(); };
  }, []);
  return !reduced;
}
