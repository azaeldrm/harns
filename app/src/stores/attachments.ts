import { create } from "zustand";

/** Files on their way to (or landed beside) an agent, per session, shown above the composer until sent. */
export type Attachment = { name: string; path?: string; bytes?: number; uploading: boolean; error?: string };
type Store = {
  bySession: Record<string, Attachment[]>;
  /** Text from "Paste from clipboard", waiting for the composer to take it into the message. */
  paste: Record<string, string>;
  setPaste(s: string, text: string): void; takePaste(s: string): void;
  remove(s: string, name: string): void;
  add(s: string, a: Attachment): void; update(s: string, name: string, patch: Partial<Attachment>): void; clear(s: string): void };

export const useAttachments = create<Store>((set) => ({
  bySession: {},
  paste: {},
  setPaste: (s, text) => set((st) => ({ paste: { ...st.paste, [s]: text } })),
  takePaste: (s) => set((st) => { const { [s]: _, ...rest } = st.paste; return { paste: rest }; }),
  remove: (s, name) => set((st) => ({ bySession: { ...st.bySession, [s]: (st.bySession[s] ?? []).filter((a) => a.name !== name) } })),
  add: (s, a) => set((st) => ({ bySession: { ...st.bySession, [s]: [...(st.bySession[s] ?? []), a] } })),
  update: (s, name, patch) => set((st) => ({ bySession: { ...st.bySession, [s]: (st.bySession[s] ?? []).map((a) => (a.name === name ? { ...a, ...patch } : a)) } })),
  clear: (s) => set((st) => { const { [s]: _, ...rest } = st.bySession; return { bySession: rest }; }),
}));
