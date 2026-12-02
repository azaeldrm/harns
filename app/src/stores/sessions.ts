import { create } from "zustand";

/** What a chat view draws for a session: shaped rows (core's session model), its note and metadata. */
export type SessionView = { messages: any[]; note: string; clipped: boolean; meta: Record<string, any>; path: string; reading: boolean; error?: string };
type SessionsStore = { byKey: Record<string, SessionView>; set(key: string, v: SessionView): void };

export const useSessions = create<SessionsStore>((set) => ({
  byKey: {},
  set: (key, v) => set((s) => ({ byKey: { ...s.byKey, [key]: v } })),
}));
