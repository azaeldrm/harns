import { requireNativeModule, type EventSubscription } from "expo-modules-core";

export type HostKey = { alg: string; key: string; sha256: string };
export type CloseReason = "eof" | "network" | "closed" | "host_key_changed" | "auth_failed";
/** Error codes thrown by the native side (`error.code`). */
export type SshErrorCode = "auth_failed" | "unreachable" | "timeout" | "network" | "host_key_changed" | "bootstrap_failed" | "closed"
  | "no_context" | "watcher_not_allowed" | "hc_missing";

type Native = {
  /** Whether Tailscale's VPN is up on this phone (an interface holds a Tailscale address). */
  isTailscaleUp(): boolean;
  ensureKey(comment: string): Promise<{ publicKey: string }>;
  /** The key that encrypts harns's own data in builds that run agents on the phone (src/storage/sealed.ts); null when missing or damaged. */
  dataKey(): string | null;
  /** Makes a new one, for a store about to be made. */
  renewDataKey(): void;
  /** Whether the settings are in the encrypted store; saying they no longer are forgets the key. */
  isDataMoved(): boolean;
  setDataMoved(moved: boolean): void;
  /** Whether the person chose to start over, so an empty encrypted store isn't damage. */
  isDataFresh(): boolean;
  setDataFresh(fresh: boolean): void;
  /** Deletes an MMKV store's files, even while it's open (MMKV's own delete would crash it). */
  deleteStore(id: string): void;
  /** Copies an MMKV store's files before it's opened, unless an earlier copy still waits. */
  copyStore(id: string, to: string): void;
  /** Moves files of harns's folder, with their sealed key, into `damaged/<time>`, for recovery. */
  setAside(paths: string[]): void;
  /** Ends harns's process: MMKV keeps an opened store for as long as it runs. */
  quit(): void;
  probeHostKey(host: string, port: number): Promise<HostKey>;
  bootstrap(host: string, port: number, user: string, password: string, alg: string, key: string, comment: string): Promise<void>;
  openLink(id: string, host: string, port: number, user: string, alg: string, key: string, command: string): Promise<void>;
  write(id: string, base64: string): void;
  close(id: string): Promise<void>;
  /** Debug builds: how many files under the app's data dir contain `needle` (proves a password never reached disk). */
  debugScanDataDir(needle: string): Promise<number>;
  /** Starts the background watcher (foreground service + headless JS task); throws `watcher_not_allowed` when Android refuses. */
  startWatcher(machines: number, maxHours: number): Promise<void>;
  updateWatcher(machines: number): void;
  stopWatcher(): Promise<void>;
  isWatching(): boolean;
  /** Posts or replaces notification `id` on `channel` ("needs-you" | "agent-done"); Yes/No need the phone unlocked. */
  notify(id: string, channel: string, title: string, body: string, link: string, yes: string | null, no: string | null): void;
  clearNotification(id: string): void;
  isIgnoringBatteryOptimizations(): boolean;
  requestIgnoreBatteryOptimizations(): void;
  addListener(event: "onWatcherStopped", fn: (e: { reason: "stopped" | "max" | "timeout" | "destroyed" }) => void): EventSubscription;
  addListener(event: "onNotificationAction", fn: (e: { id: string; action: "yes" | "no" }) => void): EventSubscription;
  addListener(event: "onData", fn: (e: { id: string; data: string }) => void): EventSubscription;
  addListener(event: "onClosed", fn: (e: { id: string; reason: CloseReason }) => void): EventSubscription;
};

/** harns's SSH module (Android). Bytes cross the bridge as Base64. */
export const HarnsSsh = requireNativeModule<Native>("HarnsSsh");
