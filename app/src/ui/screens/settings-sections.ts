import { useFocusEffect } from "expo-router";
import { HarnsBridge, type BridgeAccess } from "harns-bridge";
import { useCallback, useEffect } from "react";
import { AppState } from "react-native";
import { MODEL_NAMES, effectiveEngine, type ModelId, type ModelState } from "roar";
import { create } from "zustand";
import { background } from "@/services/background";
import { watchPermissionsGranted, watchPermissionsStatus } from "@/services/watch-permissions";
import type { Machine } from "@/stores/machines";
import type { VoiceEngine } from "@/stores/settings";
import type { IconName } from "@/ui/Icon";

export type SettingsSectionId =
  | "general"
  | "chat"
  | "voice-input"
  | "stats"
  | "notifications"
  | "voice-assistant"
  | "machines"
  | "about";

export type SettingsSection = {
  id: SettingsSectionId;
  icon: IconName;
  name: string;
  defaultSubtitle: string;
};

/** The eight Settings sections, in menu order. */
export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  { id: "general", icon: "smartphone", name: "General", defaultSubtitle: "Colours, app font, context bar" },
  { id: "chat", icon: "message", name: "Chat & terminal", defaultSubtitle: "How agents open, fonts, key bar" },
  { id: "voice-input", icon: "mic", name: "Voice input", defaultSubtitle: "Mic, speech to text models" },
  { id: "stats", icon: "gauge", name: "Stats", defaultSubtitle: "Parts shown, Models style" },
  { id: "notifications", icon: "bell", name: "Notifications", defaultSubtitle: "When to notify, watching in the background" },
  { id: "voice-assistant", icon: "audio-lines", name: "Voice assistant", defaultSubtitle: "Hoxus voice control" },
  { id: "machines", icon: "server", name: "Machines", defaultSubtitle: "No machines yet" },
  { id: "about", icon: "info", name: "About", defaultSubtitle: "" },
];

const SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((s) => s.id));

/** Parses a route param into a valid SettingsSectionId, or null when unknown. */
export function parseSettingsSection(raw: string | string[] | undefined): SettingsSectionId | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return value && SECTION_IDS.has(value) ? (value as SettingsSectionId) : null;
}

/** Looks up a Settings section definition by id. */
export function sectionById(id: SettingsSectionId): SettingsSection {
  return SETTINGS_SECTIONS.find((s) => s.id === id) ?? SETTINGS_SECTIONS[0];
}

/** A fingerprint short enough to compare by eye: its first and last eight digits. */
export const shortKey = (sha: string) => `${sha.slice(0, 8)}…${sha.slice(-8)}`.toUpperCase();

/** What the row says under its label, and whether the Hoxus allowed is no longer the one installed. */
export function hoxusLine({ installed, pinned }: BridgeAccess): { line: string; changed: boolean } {
  if (!installed) return { line: pinned ? "Hoxus isn't installed any more" : "Hoxus isn't installed on this phone", changed: false };
  if (!pinned) return { line: "It could see, message, start and close agents on every machine", changed: false };
  if (installed !== pinned) return { line: `Refused: the installed Hoxus is signed with another key (${shortKey(installed)}) than the one allowed (${shortKey(pinned)})`, changed: true };
  return { line: `Only the Hoxus signed with key ${shortKey(pinned)}`, changed: false };
}

export type WatchPermissionsStatus = {
  notifications: boolean;
  battery: boolean;
};

/** Copy for whichever watch permission is missing, or null when both are granted. */
export function notificationPermissionIssue(status: WatchPermissionsStatus): { line: string; hint: string } | null {
  if (!status.notifications) {
    return {
      line: "Android isn't allowing notifications",
      hint: "Nothing below can reach you until it does",
    };
  }
  if (!status.battery) {
    return {
      line: "Android can pause background watching",
      hint: "Battery optimisation can stop alerts when harns is closed",
    };
  }
  return null;
}

export type SectionStatusInput = {
  notificationsStatus: WatchPermissionsStatus;
  voiceInput: boolean;
  voiceEngine: VoiceEngine;
  npu: boolean;
  models: Record<ModelId, ModelState> | null;
  hoxusAccess: BridgeAccess;
  machines: readonly Pick<Machine, "name">[];
  version: string;
};

/** Computes a section row's second line and whether it shows the attention ("!") ring. */
export function sectionSubtitle(section: SettingsSection, status: SectionStatusInput): { line: string; warn: boolean } {
  if (section.id === "notifications") {
    const issue = notificationPermissionIssue(status.notificationsStatus);
    if (issue) return { line: issue.line, warn: true };
    return { line: section.defaultSubtitle, warn: false };
  }
  if (section.id === "voice-input") {
    if (status.voiceInput && status.models) {
      const eff = effectiveEngine(status.voiceEngine, status.npu);
      const m = status.models[eff];
      const name = MODEL_NAMES[eff];
      if (m.status === "absent") return { line: `${name} isn't downloaded yet`, warn: false };
      if (m.status === "downloading") return { line: `Downloading ${name}, ${m.percent}%`, warn: false };
      if (m.status === "waiting") return { line: `${name} is waiting for Wi-Fi`, warn: false };
      if (m.status === "paused") return { line: `${name} download is paused`, warn: true };
      if (m.status === "failed") return { line: `${name} download stopped`, warn: true };
    }
    return { line: section.defaultSubtitle, warn: false };
  }
  if (section.id === "voice-assistant") {
    if (hoxusLine(status.hoxusAccess).changed) {
      return { line: "Hoxus is signed with another key", warn: true };
    }
    return { line: section.defaultSubtitle, warn: false };
  }
  if (section.id === "machines") {
    const line = status.machines.length > 0 ? status.machines.map((m) => m.name).join(", ") : "No machines yet";
    return { line, warn: false };
  }
  if (section.id === "about") {
    return { line: `harns ${status.version}`, warn: false };
  }
  return { line: section.defaultSubtitle, warn: false };
}

const ALL_PERMISSIONS_GRANTED: WatchPermissionsStatus = { notifications: true, battery: true };

const useWatchPermissionsStore = create<{
  status: WatchPermissionsStatus;
  setStatus(status: WatchPermissionsStatus): void;
}>((set) => ({
  status: ALL_PERMISSIONS_GRANTED,
  setStatus: (status) => set((s) => (
    s.status.notifications === status.notifications && s.status.battery === status.battery
      ? s
      : { status }
  )),
}));

/** Shared reactive check for notification + battery permissions so the rail and Notifications page stay in sync. */
export async function recheckWatchPermissions(): Promise<WatchPermissionsStatus> {
  const status = typeof watchPermissionsStatus === "function"
    ? await watchPermissionsStatus()
    : await watchPermissionsGranted().then((granted) => ({ notifications: granted, battery: granted }));
  useWatchPermissionsStore.getState().setStatus(status);
  return status;
}

export function useWatchPermissions(): { granted: boolean; status: WatchPermissionsStatus; recheck: () => Promise<WatchPermissionsStatus> } {
  const status = useWatchPermissionsStore((s) => s.status);
  const granted = status.notifications && status.battery;
  const recheck = useCallback(() => recheckWatchPermissions(), []);
  useEffect(() => {
    background(recheck());
    const sub = AppState.addEventListener("change", (st) => {
      if (st === "active") background(recheck());
    });
    return () => sub.remove();
  }, [recheck]);
  useFocusEffect(useCallback(() => { background(recheck()); }, [recheck]));
  return { granted, status, recheck };
}

const useHoxusAccessStore = create<{
  access: BridgeAccess | null;
  setAccess(access: BridgeAccess): void;
}>((set) => ({
  access: null,
  setAccess: (access) => set((s) => (
    s.access && s.access.installed === access.installed && s.access.pinned === access.pinned
      ? s
      : { access }
  )),
}));

/** Resets shared reactive settings status stores (used between tests). */
export function resetSettingsStatusStores(): void {
  useWatchPermissionsStore.setState({ status: ALL_PERMISSIONS_GRANTED });
  useHoxusAccessStore.setState({ access: null });
}

/** Shared reactive state for Hoxus bridge access so the rail and Voice assistant page stay in sync. */
export function useHoxusAccess(): {
  access: BridgeAccess;
  setAccess: (next: BridgeAccess) => void;
  check: () => void;
} {
  const stored = useHoxusAccessStore((s) => s.access);
  const setAccess = useCallback((next: BridgeAccess) => {
    useHoxusAccessStore.getState().setAccess(next);
  }, []);
  const check = useCallback(() => {
    useHoxusAccessStore.getState().setAccess(HarnsBridge.access());
  }, []);
  // Hoxus may be installed, updated or removed while harns is behind it
  useFocusEffect(check);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener("change", (s) => {
      if (s === "active") check();
    });
    return () => sub.remove();
  }, [check]);
  const access = stored ?? HarnsBridge.access();
  return { access, setAccess, check };
}
