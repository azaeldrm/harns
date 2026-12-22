import { useWindowDimensions } from "react-native";

/** Narrower than this, a wide-and-short window (an upright phone's split screen) has no room for two bars side by side. */
const ROOM = 560;
/** A window whose shorter side is at least this is a tablet's (Android's own line, sw600dp). */
const TABLET = 600;

/** Whether a window this size is a tablet's, either way up; a narrow split screen on one is a phone's. */
export const isTablet = (width: number, height: number) => Math.min(width, height) >= TABLET;

/**
 * Whether the window is a phone on its side: wider than tall, with room to put bars side by side, and too short to
 * stack them, as a tablet can. Follows rotation.
 */
export function useLandscape(): boolean {
  const { width, height } = useWindowDimensions();
  return width > height && width >= ROOM && !isTablet(width, height);
}
