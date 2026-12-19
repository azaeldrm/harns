/**
 * Keeps what the Stats panel reads from herdr steady across renders. herdr hands a mod a new copy of a shared value on
 * every read, so a memo that compares what it was given by identity never holds; this keeps the earlier copy while the
 * value is the same.
 */

/**
 * `memo` (what the last call returned, `{value, json}`) while `value` holds the same as its value (compared as JSON,
 * which a shared value always is, the last one's text kept so it isn't written out again), else `value` with its JSON:
 * so a memo keyed on `.value` (activityView's) is worked out again only when it changes.
 */
export function steady(memo, value) {
  const json = JSON.stringify(value);
  return memo && memo.json === json ? memo : { value, json };
}
