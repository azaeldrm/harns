import { useContext } from "react";
import { SafeAreaInsetsContext } from "react-native-safe-area-context";

/** The status bar's height (the safe area's top inset), so screens start below it and scroll beneath nothing. */
export function useTopInset(): number {
  return useContext(SafeAreaInsetsContext)?.top ?? 34; // 34: a typical status bar, when there's no provider (tests)
}

/** The height of Android's navigation bar or taskbar, for what has no tab bar under it to keep clear of it. */
export function useBottomInset(): number {
  return useContext(SafeAreaInsetsContext)?.bottom ?? 0;
}
