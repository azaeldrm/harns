import { useWindowDimensions } from "react-native";
import { COLUMN_MAX } from "@harns/core/model/chat-column.js";

/**
 * The side padding that keeps a full-width screen's content in one centred column of at most COLUMN_MAX: `gutter` until
 * the window is wider than the column and both gutters. As padding, not a narrower box, so the margins scroll too.
 */
export function useColumnPad(gutter = 16): number {
  const { width } = useWindowDimensions();
  return Math.max(gutter, (width - COLUMN_MAX) / 2);
}
