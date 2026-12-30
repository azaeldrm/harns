import { create } from "zustand";
import type { SettingsSectionId } from "@/ui/screens/settings-sections";

/** What a tablet's middle pane shows over the chat. */
export type Middle = "settings" | "stats";

/** What a tablet's middle pane holds as a bottom panel over its content (machine card, agent actions, or key bar editor). */
export type PanePanel =
  | { kind: "machine"; machine: string }
  | { kind: "agent"; machine: string; address: string }
  | { kind: "terminal-keys" };

/**
 * Transient UI state: the selected agent (on a tablet, the one in the chat pane), how many times one was opened there from
 * elsewhere (each opens it afresh, on its kept view), what a tablet shows over its chat (`middle`), the open or last
 * Settings section (`settingsSection`, kept when Settings closes), any bottom detail panel over the middle pane
 * (`panel`), whether Past sessions covers its machines, whether the chat has its window to itself (`alone`: Ctrl+B),
 * and the machines folded on the tree (tap a machine; not kept, as the desktop). Selecting an agent brings the chat
 * back, and with none left the side panes.
 */
type UiStore = {
  selected?: string; select(key?: string): void;
  shows: number; show(key: string): void;
  middle: Middle | null; setMiddle(middle: Middle | null): void;
  settingsSection: SettingsSectionId; setSettingsSection(section: SettingsSectionId): void;
  panel: PanePanel | null; setPanel(panel: PanePanel | null): void;
  past: boolean; setPast(open: boolean): void;
  alone: boolean; setAlone(alone: boolean): void;
  folded: Record<string, true>; toggleFold(machineId: string): void; unfold(machineId: string): void;
};
export const useUi = create<UiStore>((set) => ({
  select: (selected) => set((s) => ({
    selected,
    middle: null,
    ...(selected && selected !== s.selected ? { panel: null } : {}),
    ...(selected ? {} : { alone: false }),
  })),
  shows: 0,
  show: (selected) => set((s) => ({ selected, middle: null, panel: null, shows: s.shows + 1 })),
  middle: null,
  setMiddle: (middle) => set((s) => ({ middle, panel: middle ? null : s.panel })),
  settingsSection: "general",
  setSettingsSection: (settingsSection) => set({ settingsSection }),
  panel: null,
  setPanel: (panel) => set({ panel }),
  past: false,
  setPast: (past) => set({ past }),
  alone: false,
  setAlone: (alone) => set({ alone }),
  folded: {},
  toggleFold: (id) => set((s) => {
    const { [id]: was, ...rest } = s.folded;
    return { folded: was ? rest : { ...rest, [id]: true } };
  }),
  unfold: (id) => set((s) => {
    if (!s.folded[id]) return s;
    const { [id]: _, ...rest } = s.folded;
    return { folded: rest };
  }),
}));
