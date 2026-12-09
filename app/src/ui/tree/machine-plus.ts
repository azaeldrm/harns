import { links } from "@/services/links";
import { spaceFor, startTerminal } from "@/services/new-agent";
import type { MachineState } from "@/stores/machines";
import type { IconName } from "@/ui/Icon";

export type MachinePlusChoice = "terminal" | "chat";
export type MachinePlusItem = { id: MachinePlusChoice; label: string; icon: IconName };

/** The choices offered by a machine row's + button on the Machines tree. */
export const MACHINE_PLUS_ITEMS: readonly MachinePlusItem[] = [
  { id: "terminal", label: "Terminal", icon: "terminal" },
  { id: "chat", label: "Chat", icon: "message" },
];

export type AnchorRect = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

/** Initial dimensions for the machine + popover before onLayout measures it. */
export const MACHINE_MENU_SIZE: Size = { width: 176, height: 106 };

const MARGIN = 10;
const GAP = 4;
const BUTTON_SIZE: Size = { width: 36, height: 36 };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/** Whether a new terminal or chat can be started on a machine in `state`. */
export const canStartOnMachine = (state?: MachineState): boolean => state === "connected";

/**
 * Places the small popover anchored to the + button: right-aligned with it and below by default, flipping above when
 * there isn't room beneath it, and always kept inside the viewport margins.
 */
export function menuPosition(anchor: AnchorRect | null, viewport: Size, menu: Size = MACHINE_MENU_SIZE, fallbackTop = 90): { top: number; left: number } {
  const maxLeft = viewport.width - menu.width - MARGIN;
  const maxTop = viewport.height - menu.height - MARGIN;
  if (!anchor) {
    return {
      left: clamp(maxLeft, MARGIN, maxLeft),
      top: clamp(fallbackTop, MARGIN, maxTop),
    };
  }
  const left = clamp(anchor.x + anchor.width - menu.width, MARGIN, maxLeft);
  const below = anchor.y + anchor.height + GAP;
  const top = below + menu.height + MARGIN <= viewport.height
    ? Math.max(MARGIN, below)
    : clamp(anchor.y - menu.height - GAP, MARGIN, maxTop);
  return { top, left };
}

/**
 * Estimates the + button's window rect synchronously from a touch event so the popover opens in place on the first
 * frame (before measureInWindow answers); returns null when coordinates are absent (accessibility activation or tests).
 */
export function anchorFromPress(
  event: { nativeEvent?: { pageX?: number; pageY?: number; locationX?: number; locationY?: number } } | undefined,
  size: Size = BUTTON_SIZE,
): AnchorRect | null {
  const n = event?.nativeEvent;
  if (!n || typeof n.pageX !== "number" || typeof n.pageY !== "number") return null;
  if (!Number.isFinite(n.pageX) || !Number.isFinite(n.pageY)) return null;
  if (n.pageX === 0 && n.pageY === 0) return null;
  const lx = typeof n.locationX === "number" && Number.isFinite(n.locationX) ? n.locationX : size.width / 2;
  const ly = typeof n.locationY === "number" && Number.isFinite(n.locationY) ? n.locationY : size.height / 2;
  return { x: n.pageX - lx, y: n.pageY - ly, width: size.width, height: size.height };
}

/**
 * Starts a plain login terminal on `machineId` in its latest herdr space (or a fresh one) over its active hc link.
 * Returns the new terminal's address, or null if the machine is not connected.
 */
export async function launchMachineTerminal(
  machineId: string,
  state: MachineState | undefined,
  terminals: Record<string, any> | undefined,
): Promise<string | null> {
  if (!canStartOnMachine(state)) return null;
  const conn = links.service(machineId)?.conn;
  if (!conn) return null;
  return startTerminal(conn, spaceFor(Object.values(terminals ?? {})));
}
