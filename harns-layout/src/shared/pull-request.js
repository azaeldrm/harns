/** How long a branch's pull request, once read, stands before it's read again, in ms. */
export const AGAIN_MS = 3 * 60 * 1000;

/**
 * The open pull requests of the branches shown, read with `gh pr view` through herdr's `exec`, one read at a time, and
 * kept by machine, folder and branch. `clock` gives the time in ms.
 */
export function pullRequests(exec, clock = () => Date.now()) {
  const known = new Map();
  let asking = false;
  let waiting = [];

  /** Wakes everyone awaiting landing(): a read landed, so what shows and when to read next may have moved. */
  const landed = () => { const woken = waiting; waiting = []; for (const wake of woken) wake(); };

  /**
   * The open PR ({ number, title, url }) of `branch` in `folder` on `machine` as last read, or null; starts reading it
   * (again) in the background when it's due and no other read is under way.
   */
  function read(machine, folder, branch) {
    if (!folder || !branch) return null;
    const key = JSON.stringify([machine ?? null, folder, branch]);
    const entry = known.get(key);
    if (!asking && (!entry || clock() - entry.at > AGAIN_MS)) {
      asking = true;
      exec("gh", ["pr", "view", "--json", "number,title,url,state"], { cwd: folder, on: machine ?? undefined, timeout: 15000 })
        .then(r => {
          const pr = r.code === 0 ? JSON.parse(r.stdout) : null;
          known.set(key, { at: clock(), pr: pr?.state === "OPEN" && pr.url ? { number: pr.number, title: pr.title, url: pr.url } : null });
        })
        .catch(() => known.set(key, { at: clock(), pr: null }))
        .finally(() => { asking = false; landed(); });
    }
    return entry?.pr ?? null;
  }

  /**
   * When the branch's pull request is due to be read again (ms since the epoch), so the view that shows it can draw
   * once then; null before its first read lands and while any read is under way, as that read's landing wakes it.
   */
  function nextReadAt(machine, folder, branch) {
    if (!folder || !branch || asking) return null;
    const entry = known.get(JSON.stringify([machine ?? null, folder, branch]));
    return entry ? entry.at + AGAIN_MS + 1 : null;
  }

  /**
   * Resolves when the next read lands, changed or not: the view draws again to show it, to start a read another one
   * held back, and to learn when the next is due.
   */
  function landing() { return new Promise(resolve => waiting.push(resolve)); }

  return { read, nextReadAt, landing };
}
