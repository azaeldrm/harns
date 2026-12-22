import { useWindowDimensions } from "react-native";

/** Narrower than this, a wide-and-short window (an upright phone's split screen) has no room for two bars side by side. */
const ROOM = 560;

/** Whether the window is a phone on its side: wider than tall, with room to put bars side by side. Follows rotation. */
export function useLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return width > height && width >= ROOM;
}
