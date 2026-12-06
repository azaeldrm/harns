/** Times as harns writes them, the same on the desktop and the phone. */

/** A turn's length: "8s", "42s", "3m 05s", "1h 02m". */
export function turnDuration(secs) {
  const n = Math.round(secs);
  if (n < 60) return `${n}s`;
  if (n < 3600) return `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, "0")}s`;
  return `${Math.floor(n / 3600)}h ${String(Math.floor((n % 3600) / 60)).padStart(2, "0")}m`;
}

/** How long something has been so (milliseconds): "<1m", "5m", "3h", "2d". */
export function age(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** A machine's uptime (seconds): "up 3d 4h", "up 5h 12m", "up 9m"; "" when unknown. */
export function uptime(sec) {
  if (sec == null || !Number.isFinite(sec)) return "";
  const m = Math.floor(sec / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  return d ? `up ${d}d ${h % 24}h` : h ? `up ${h}h ${m % 60}m` : `up ${m}m`;
}
