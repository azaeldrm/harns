/**
 * Pure agent ordering rules shared by the desktop sidebar and the phone's machine tree: seeds an order from the first
 * list, moves an agent to the top when it is new, starts needing you (`blocked`), or finishes (`working` -> `idle` or
 * `done`, with `done` counted as `idle`), supports manual drag reordering within a group, sorts lists by the kept
 * order, and prunes vanished entries after 30 days. Keys are supplied by the caller (addresses on the desktop, live
 * session keys `machine/address@created` on the phone).
 */

/** How long a vanished agent's state and position stay remembered before being dropped (30 days). */
export const ORDER_TTL_MS = 30 * 86400000;

/** Normalizes an agent status for order transitions (`done` counts as `idle` so viewing a finished agent doesn't re-rise). */
export function normalizeStatus(status) {
  return status === "done" ? "idle" : status;
}

/**
 * Moves `key` to the front of `order`, returning `order` unchanged when it is already first.
 * @param {string[]} order
 * @param {string} key
 * @returns {string[]}
 */
export function toTop(order, key) {
  if (order[0] === key && order.indexOf(key, 1) === -1) return order;
  return [key, ...order.filter((x) => x !== key)];
}

/**
 * Moves `key` before (`after` false) or after (`after` true) `target` in `order`. When `groupOf` is given, refuses
 * moves across different groups. Returns `order` unchanged when nothing moves or `target` isn't in `order`.
 * @param {string[]} order
 * @param {string} key
 * @param {string} target
 * @param {boolean} [after]
 * @param {((key: string) => unknown) | null} [groupOf]
 * @returns {string[]}
 */
export function moveTo(order, key, target, after = false, groupOf = null) {
  if (key === target) return order;
  if (groupOf && groupOf(key) !== groupOf(target)) return order;
  const rest = order.filter((x) => x !== key);
  const at = rest.indexOf(target);
  if (at < 0) return order;
  rest.splice(after ? at + 1 : at, 0, key);
  if (rest.length === order.length && rest.every((x, i) => x === order[i])) return order;
  return rest;
}

/**
 * Sorts `list` by `order` using `keyOf`; keys not yet in `order` sort ahead of listed ones, preserving input order.
 * @template T
 * @param {T[]} list
 * @param {string[]} order
 * @param {(item: T) => string} [keyOf]
 * @returns {T[]}
 */
export function sortByOrder(list, order, keyOf = (x) => /** @type {any} */ (x)) {
  const at = new Map(order.map((x, i) => [x, i]));
  return [...list].sort((x, y) => (at.get(keyOf(x)) ?? -1) - (at.get(keyOf(y)) ?? -1));
}

/**
 * Steps `(order, changed)` forward from the current top-level agents `items` (`[{ key, status }]`) at timestamp `now`.
 * Of several that rise at once, the last listed ends up first, as moving each to the top in turn did.
 * Returns `{ order, changed, orderChanged, changedDirty }`, reusing the input references when nothing changed.
 * @param {string[]} order
 * @param {Record<string, { s: string, at: number }>} changed
 * @param {{ key: string, status: string }[]} items
 * @param {number} now
 * @param {number} [ttlMs]
 * @returns {{ order: string[], changed: Record<string, { s: string, at: number }>, orderChanged: boolean, changedDirty: boolean }}
 */
export function track(order, changed, items, now, ttlMs = ORDER_TTL_MS) {
  const seeding = order.length === 0;
  let nextOrder = order;
  let orderChanged = false;

  if (seeding) {
    const seeded = [];
    const seen = new Set();
    for (const item of items) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      seeded.push(item.key);
    }
    if (seeded.length) {
      nextOrder = seeded;
      orderChanged = true;
    }
  } else {
    const inOrder = new Set(order);
    const rise = [];
    const riseSet = new Set();
    for (const item of items) {
      const s = normalizeStatus(item.status);
      const was = changed[item.key]?.s;
      const rises = !inOrder.has(item.key) || (was !== s && (s === "blocked" || (s === "idle" && was === "working")));
      if (rises && !riseSet.has(item.key)) {
        rise.push(item.key);
        riseSet.add(item.key);
      }
    }
    if (rise.length) {
      const candidate = [...rise.reverse(), ...order.filter((k) => !riseSet.has(k))];
      if (candidate.length !== order.length || candidate.some((k, i) => k !== order[i])) {
        nextOrder = candidate;
        orderChanged = true;
      }
    }
  }

  let nextChanged = changed;
  let changedDirty = false;
  for (const item of items) {
    const s = normalizeStatus(item.status);
    if (nextChanged[item.key]?.s === s) continue;
    if (nextChanged === changed) nextChanged = { ...changed };
    nextChanged[item.key] = { s, at: now };
    changedDirty = true;
  }

  const listed = new Set(items.map((item) => item.key));
  for (const [k, c] of Object.entries(nextChanged)) {
    if (!listed.has(k) && now - c.at > ttlMs) {
      if (nextChanged === changed) nextChanged = { ...changed };
      delete nextChanged[k];
      changedDirty = true;
    }
  }

  if (changedDirty || orderChanged) {
    const kept = nextOrder.filter((k) => listed.has(k) || nextChanged[k]);
    if (kept.length !== nextOrder.length) {
      nextOrder = kept;
      orderChanged = true;
    }
  }

  return { order: nextOrder, changed: nextChanged, orderChanged, changedDirty };
}
