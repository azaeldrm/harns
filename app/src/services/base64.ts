/**
 * Base64 as hc and the native modules carry it (terminal.run's stdout, attach streams, SSH data, typed text): bytes,
 * and UTF-8 text. The only place atob and btoa are used (lint: no-restricted-globals). Text goes through
 * TextEncoder/TextDecoder, never escape/unescape, which throw on a character split across two chunks.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export const base64ToBytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));

export const textToBase64 = (text: string): string => bytesToBase64(new TextEncoder().encode(text));

/** UTF-8 text from Base64: "" for none or input that isn't Base64; bytes that aren't UTF-8 read as U+FFFD. */
export function base64ToText(b64?: string | null): string {
  if (!b64) return "";
  try { return new TextDecoder().decode(base64ToBytes(b64)); } catch { return ""; }
}

/** Text from Base64 chunks as they arrive (a character may be split between two): `read(chunk)` each, `end()` once. */
export function base64TextStream() {
  const dec = new TextDecoder();
  return { read: (b64: string) => dec.decode(base64ToBytes(b64), { stream: true }), end: () => dec.decode() };
}
