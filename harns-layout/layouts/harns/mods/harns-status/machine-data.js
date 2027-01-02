import { View, div } from 'gpui-kit';
import { machines, agents, shared, setShared } from 'herdr';
import { PLATFORMS, platformOf, forgetPlatform, runOn, localMachineName } from './platforms.js';
import { gpuLines } from './gpus.js';
import { fromProbe, servicesOf, tellingError } from './usage.js';
import { look, endedApps } from './turns.js';
import { nextStats } from './redraw.js';

const key = name => name ?? '@local';
const valid = n => typeof n === 'number' && Number.isFinite(n);
const PROBE_EVERY = 1000;
const READ_AFTER = 2000;
const USAGE_EVERY = 15 * 60 * 1000;
const SERVICES = ['Claude', 'Codex', 'Antigravity', 'OpenCode'];

export default class MachineStats extends View {
  init(_props, cx) {
    cx.spawn(async () => {
      const name = await localMachineName();
      if (shared('harness.local-hostname') !== name) setShared('harness.local-hostname', name);
      const label = String(shared('harness.local-name') ?? '').trim() || name;
      if (shared('machine.local-label') !== label) setShared('machine.local-label', label);
    });
    this.samples = {};
    this.published = {};
    this.pending = {};
    this.raw = {};
    this.seen = null;
    this.usageDue = new Map();
    this.usageFrom = {};
    this.usageAgain = new Set();
    cx.timer.every(PROBE_EVERY, cx => this.refresh(cx));
    this.refresh(cx);
    cx.timer.every(1000, cx => this.noticeTurns(cx));
    cx.timer.every(USAGE_EVERY, cx => this.readUsage(cx, SERVICES));
    this.readUsage(cx, SERVICES);
  }

  refresh(cx) {
    for (const machine of machines()) {
      const id = key(machine.name);
      if (machine.layout !== 'ready') {
        delete this.samples[id]; delete this.raw[id];
        this.publishStats(id, null);
        continue;
      }
      if (this.pending[id]) { this.publishStats(id, this.statsOf(id), Date.now()); continue; }
      this.pending[id] = true;
      cx.spawn(async () => {
        try {
          const platform = await platformOf(machine.name);
          let sample = null;
          try {
            const result = await runOn(machine.name, PLATFORMS[platform].probe());
            if (result.code !== 0) throw new Error('Probe failed');
            sample = JSON.parse(result.stdout.trim());
            if (!valid(sample.memory)) throw new Error('Invalid sample');
            sample.gpu = gpuLines(sample.gpus);
            delete sample.gpus;
            if (sample.cpuRaw) {
              const previous = this.raw[id];
              const now = { idle: Number(sample.cpuRaw.idle), time: Number(sample.cpuRaw.time) };
              const elapsed = previous ? now.time - previous.time : 0;
              const idle = previous ? now.idle - previous.idle : -1;
              sample.cpu = elapsed > 0 && idle >= 0 && idle <= elapsed
                ? Math.max(0, Math.min(100, 100 * (1 - idle / elapsed))) : null;
              this.raw[id] = now;
            }
          } catch { sample = null; }
          this.samples[id] = sample ? { ...sample, at: Date.now() }
            : { error: platform === 'windows' ? 'Stats unavailable' : 'Stats unavailable \u00b7 Python 3 required' };
          if (!sample) forgetPlatform(machine.name);
        } catch { this.samples[id] = { error: 'Machine unavailable' }; }
        finally {
          this.pending[id] = false;
          this.publishStats(id, this.statsOf(id));
        }
      });
    }
  }

  /**
   * Publishes machine `id`'s stats (`entry`, null for none) in shared `machine.stats` when that changes what they show
   * (redraw.js's nextStats), and at `now` while its next probe is under way, so a held-back sample goes out once that
   * probe is late. It keeps the map it published rather than reading the shared one, so the view isn't
   * redrawn by each machine's samples it doesn't show.
   */
  publishStats(id, entry, now) {
    const next = nextStats(this.published, id, entry, now);
    if (!next) return;
    this.published = next;
    setShared('machine.stats', next);
  }

  /** Machine `id`'s newest sample as shared `machine.stats` holds it, or null when it has none. */
  statsOf(id) {
    const sample = this.samples[id];
    return sample && !sample.error ? { cpu: sample.cpu, memory: sample.memory, gpu: sample.gpu, at: sample.at } : null;
  }

  /** Once a second: queues an account read for the services each finished turn spent, and runs the reads due. */
  noticeTurns(cx) {
    const now = look(agents(), machines());
    for (const app of endedApps(this.seen, now))
      for (const service of servicesOf(app)) if (!this.usageDue.has(service)) this.usageDue.set(service, Date.now() + READ_AFTER);
    this.seen = now;
    const ready = [...this.usageDue].filter(([, at]) => at <= Date.now()).map(([service]) => service);
    for (const service of ready) this.usageDue.delete(service);
    if (ready.length) this.readUsage(cx, ready);
  }

  /**
   * Reads the account's limits for `services` and publishes them: each from the machine that last answered for it, else
   * the first that does, this computer first. One whose machine is away counts as not answering.
   */
  readUsage(cx, services) {
    if (this.usageReading) { for (const s of services) this.usageAgain.add(s); return; }
    this.usageReading = true;
    cx.spawn(async cx => {
      const results = {};
      try {
        let left = [...services];
        const others = machines().filter(m => m.name && m.layout === 'ready').map(m => m.name);
        for (const s of left) if (this.usageFrom[s] && !others.includes(this.usageFrom[s])) results[s] = { error: 'No answer' };
        const hosts = [...new Set([...left.map(s => this.usageFrom[s]).filter(h => h === null || others.includes(h)), null, ...others])];
        for (const host of hosts) {
          if (!left.length) break;
          let raw = {};
          try {
            const result = await runOn(host, PLATFORMS[await platformOf(host)].usage(left));
            raw = result.code === 0 ? JSON.parse(result.stdout.trim() || '{}') : {};
          } catch {}
          for (const service of left) {
            const reading = fromProbe(raw[service]);
            if (!reading.error) { results[service] = reading; this.usageFrom[service] = host; }
            else results[service] = tellingError(results[service], reading);
          }
          left = left.filter(s => results[s]?.error);
        }
        this.publishUsage(results);
      } finally {
        this.usageReading = false;
        if (this.usageAgain.size) { const again = [...this.usageAgain]; this.usageAgain.clear(); this.readUsage(cx, again); }
      }
    });
  }

  /** Publishes the account's usage in shared `machine.usage`: each service read replaces its last reading. */
  publishUsage(results) {
    const before = shared('machine.usage') ?? {};
    const usage = { ...before };
    for (const [service, reading] of Object.entries(results)) {
      if (reading.error === 'No answer' && before[service] && !before[service].error) continue;
      usage[service] = reading;
    }
    if (JSON.stringify(usage) !== JSON.stringify(before)) setShared('machine.usage', usage);
  }

  render() { return div(); }
}
