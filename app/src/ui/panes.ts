import { createContext, useMemo } from "react";
import { useWindowDimensions } from "react-native";
import { isTablet } from "@/ui/useLandscape";

/** The panes' widths on a tablet, in dp; `stats` is 0 where Stats opens in the middle instead. */
export type Panes = { list: number; chat: number; stats: number };

/** Both side panes are a quarter of the window, up to the desktop layout's 340; Stats folds away when the chat would get too narrow. */
const SIDE_MIN = 300, SIDE_MAX = 340, CHAT_MIN = 400;

/**
 * A tablet's panes, as the desktop layout's: the machines, the chat, and on its side Stats too while the chat keeps
 * CHAT_MIN. Null in a phone's window, which shows one screen at a time.
 */
export function panesFor(width: number, height: number): Panes | null {
  if (!isTablet(width, height)) return null;
  const side = Math.round(Math.max(SIDE_MIN, Math.min(SIDE_MAX, width * 0.25)));
  if (width > height && width - 2 * side >= CHAT_MIN) return { list: side, chat: width - 2 * side, stats: side };
  const list = Math.min(side, Math.round(width * 0.4));
  return { list, chat: width - list, stats: 0 };
}

/** The window's panes. Follows rotation and split screen. */
export function usePanes(): Panes | null {
  const { width, height } = useWindowDimensions();
  return useMemo(() => panesFor(width, height), [width, height]);
}

/** Around the chat pane: its width, and how far its right edge is from the window's. Null in a screen of its own. */
export const ChatPane = createContext<{ width: number; right: number } | null>(null);
