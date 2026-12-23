import { requireNativeModule, type EventSubscription } from "expo-modules-core";

/** Error codes thrown by the native side (`error.code`). */
export type PhoneErrorCode = "no_context" | "no_toolset" | "phone_failed" | "closed";

/** Live hardware, Android and toolset readings for "This phone", read natively in the app. */
export type PhoneDeviceInfo = {
  manufacturer: string;
  model: string;
  androidVersion: string;
  sdkInt: number;
  cpuModel: string;
  cpuCores: number;
  cpuLoad: number[] | null;
  cpuPercent: number | null;
  memoryTotal: number | null;
  memoryAvailable: number | null;
  storageTotal: number | null;
  storageAvailable: number | null;
  batteryLevel: number | null;
  batteryCharging: boolean | null;
  uptimeSec: number;
  toolsVersion: string | null;
  piVersion: string | null;
};

type Native = {
  /** Whether this build carries the tools that run agents on the phone itself (-PharnsPhoneMachine=true). */
  hasToolset(): boolean;
  /** Whether the tools were unpacked (at the first link), and which of `commands` are installed on the phone. */
  status(commands: string[]): { unpacked: boolean; commands: string[] };
  /** Hardware, Android and toolset readings for the "This phone" card, read without the jailed shell. */
  deviceInfo(): Promise<PhoneDeviceInfo>;
  /** Prepares the tools, starts the phone's own hc if it isn't running, and connects to it. Bytes come as onData. */
  openLink(id: string): Promise<void>;
  write(id: string, base64: string): void;
  close(id: string): Promise<void>;
  addListener(event: "onData", fn: (e: { id: string; data: string }) => void): EventSubscription;
  addListener(event: "onClosed", fn: (e: { id: string; reason: "eof" | "closed" }) => void): EventSubscription;
};

/** The phone as a machine: its own hc, reached through a local process instead of SSH. Bytes cross the bridge as Base64. */
export const HarnsPhone = requireNativeModule<Native>("HarnsPhone");
