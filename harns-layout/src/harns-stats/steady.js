/**
 * Keeps what the Stats panel reads from herdr steady across renders. herdr hands a mod a new copy of a shared value on
 * every read, so a memo that compares what it was given by identity never holds; this gives back the earlier copy while
 * the value is the same.
 */

/**
 * `last` while `value` holds the same as it (compared as JSON, which a shared value always is), else `value`: so a memo
 * keyed on the value (activityView's) is worked out again only when it changes.
 */
export function steady(last, value) {
  return last !== undefined && JSON.stringify(last) === JSON.stringify(value) ? last : value;
}
