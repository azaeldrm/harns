import { useContext } from "react";
import { useWindowDimensions } from "react-native";
import { COLUMN_MAX } from "@harns/core/model/chat-column.js";
import { ChatPane } from "@/ui/panes";

/**
 * The side padding that keeps a screen's (or the chat pane's) content in one centred column of at most COLUMN_MAX: `gutter` until
 * it is wider than the column and both gutters. As padding, not a narrower box, so the margins scroll too.
 */
export function useColumnPad(gutter = 16): number {
  const window = useWindowDimensions().width;
  const width = useContext(ChatPane)?.width ?? window;
  return Math.max(gutter, (width - COLUMN_MAX) / 2);
}
