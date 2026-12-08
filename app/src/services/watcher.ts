import { AppRegistry, AppState } from "react-native";
import { WATCHER_IDLE, busyCount, watcherStep } from "@harns/core/model/watcher.js";
import { HarnsSsh } from "harns-ssh";
import { useMachines, useSettings, useTerminals } from "@/stores";
import { trace } from "@/dev/trace";
import { links } from "./links";
import { background } from "@/services/background";

/** How often the policy is re-checked while watching (JS timers run then: the headless task keeps them going). */
export const WATCH_TICK_MS = 15_000;

/**
 * Runs the background watcher (SPEC §5.6): applies core's policy to the app state, the busy agents and the clock; starts
 * and stops the native service, and has the links held while it runs. The service's Stop and cap come back as events.
 */
type WatchState = { running: boolean; startedAt: number; idleSince: number | null; stoppedByUser: boolean; reason?: string };

class Watcher {
  private s: WatchState = WATCHER_IDLE;
  private tick: ReturnType<typeof setInterval> | null = null;
  private waiting: (() => void)[] = [];
  private started = false;
  /** Called when the policy decides; tests replace it to observe. */
  onChange?: (running: boolean, reason?: string) => void;

  start() {
    if (this.started) return;
    this.started = true;
    AppRegistry.registerHeadlessTask("HarnsWatch", () => () => new Promise<void>((resolve) => { if (!this.s.running) resolve(); else this.waiting.push(resolve); }));
    AppState.addEventListener("change", () => this.step());
    useTerminals.subscribe(() => this.step());
    HarnsSsh.addListener("onWatcherStopped", () => this.step({ stop: true }));
  }

  step(extra: { stop?: boolean } = {}) {
    const st = useSettings.getState();
    const was = this.s.running;
    this.s = watcherStep(this.s, {
      now: Date.now(), active: AppState.currentState === "active", busy: busyCount(useTerminals.getState().byMachine),
      idleStopMs: st.watchIdleStopMin * 60_000, maxMs: st.watchMaxHours * 3_600_000, ...extra,
    });
    if (this.s.running !== was && (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1")) trace(`watcher ${this.s.running ? "start" : `stop (${this.s.reason ?? ""})`}`);
    if (this.s.running && !was) background(this.begin());
    else if (!this.s.running && was) background(this.end(this.s.reason));
    else if (this.s.running) HarnsSsh.updateWatcher(this.machines());
  }

  private machines() { return Object.values(useMachines.getState().states).filter((x: any) => x?.state === "connected").length || 1; }

  private async begin() {
    for (const m of useMachines.getState().machines) links.service(m.id)?.setWatched(true);
    try {
      await HarnsSsh.startWatcher(this.machines(), useSettings.getState().watchMaxHours);
    } catch {
      this.s = WATCHER_IDLE; // Android refused (started too late in the background): links close as they would without it
      for (const m of useMachines.getState().machines) links.service(m.id)?.setWatched(false, true);
      this.onChange?.(false, "not_allowed");
      return;
    }
    if (!this.tick) this.tick = setInterval(() => this.step(), WATCH_TICK_MS);
    this.onChange?.(true);
  }

  private async end(reason?: string) {
    if (this.tick) clearInterval(this.tick);
    this.tick = null;
    const background = AppState.currentState !== "active";
    for (const m of useMachines.getState().machines) links.service(m.id)?.setWatched(false, background);
    await HarnsSsh.stopWatcher().catch(() => {});
    this.waiting.splice(0).forEach((r) => r());
    this.onChange?.(false, reason);
  }
}

export const watcher = new Watcher();
