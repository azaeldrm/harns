// The app's native modules agree on each side: what the Kotlin module defines (Function, AsyncFunction, Events,
// its error codes), what its TypeScript wrapper declares (app/modules/<m>/index.ts), and what the unit tests' mock
// (app/src/testing/<m>-mock.ts) stands in with. A name that drifts on one side only fails on a phone.
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const read = (p) => readFileSync(join(root, p), "utf8");
const kotlin = (m) => readdirSync(join(root, `app/modules/${m}/android/src/main/java`), { recursive: true }).map(String)
  .filter((f) => f.endsWith(".kt")).map((f) => read(`app/modules/${m}/android/src/main/java/${f}`)).join("\n");
const sorted = (xs) => [...new Set(xs)].sort();

/** Kotlin's Function/AsyncFunction names (sync or not), its events, and every error code it rejects or throws with. */
function native(m) {
  const kt = kotlin(m);
  const fns = Object.fromEntries([...kt.matchAll(/\b(Async)?Function\("(\w+)"\)/g)].map(([, a, n]) => [n, a ? "async" : "sync"]));
  const events = [...kt.matchAll(/\bEvents\(([^)]*)\)/g)].flatMap(([, list]) => [...list.matchAll(/"(\w+)"/g)].map((x) => x[1]));
  const codes = [...kt.matchAll(/\b(?:CodedException|SshFailure|EngineError|reject)\((?:if \([^)]*\)\s*)?"(\w+)"(?:\s*else\s*"(\w+)")?/g)].flatMap(([, a, b]) => (b ? [a, b] : [a]));
  return { fns, events: sorted(events), codes: sorted(codes) };
}

/** The wrapper's `type Native = { … }`: its methods (sync unless they return a Promise), events and error-code unions. */
function wrapper(m) {
  const ts = read(`app/modules/${m}/index.ts`);
  const body = /type Native = \{([\s\S]*?)\n\};/.exec(ts)?.[1] ?? "";
  const fns = Object.fromEntries([...body.matchAll(/^ {2}(\w+)\([^)]*\): ([^;]+);/gm)].filter(([, n]) => n !== "addListener").map(([, n, r]) => [n, /^Promise</.test(r) ? "async" : "sync"]));
  const events = [...body.matchAll(/addListener\(event: "(\w+)"/g)].map((x) => x[1]);
  const codes = [...ts.matchAll(/export type \w*(?:ErrorCode|Reason)\w* = ([^;]+);/g)].flatMap(([, u]) => [...u.matchAll(/"(\w+)"/g)].map((x) => x[1]));
  return { fns, events: sorted(events), codes: sorted(codes) };
}

const mockKeys = (m) => {
  const text = read(`app/src/testing/${m}-mock.ts`);
  const body = /export const \w+ = \{([\s\S]*?)\n\};/.exec(text)?.[1] ?? "";
  return sorted([...body.matchAll(/^ {2}(\w+):/gm)].map((x) => x[1]));
};

for (const m of ["harns-bridge", "harns-keys", "harns-share", "harns-ssh", "harns-voice"]) {
  test(`${m}: Kotlin, its TypeScript wrapper and its mock name the same functions and events`, () => {
    const k = native(m), w = wrapper(m);
    assert.deepEqual(w.fns, k.fns, "index.ts's Native lists each Function (sync) and AsyncFunction (a Promise) the module defines, and no other");
    assert.deepEqual(w.events, k.events, "index.ts has an addListener for each of the module's Events, and no other");
    assert.deepEqual(mockKeys(m), sorted([...Object.keys(k.fns), ...(k.events.length ? ["addListener"] : [])]), `app/src/testing/${m}-mock.ts stands in for exactly these`);
  });
  test(`${m}: every error code the module rejects with is in its TypeScript union`, () => {
    const { codes } = native(m), known = new Set(wrapper(m).codes);
    assert.deepEqual(codes.filter((c) => !known.has(c)), [], "add them to index.ts's error-code type, so callers can tell them apart");
  });
}

test("harns-terminal: the view's functions, events and props agree with its wrapper, and the mock exposes its handle", () => {
  const kt = kotlin("harns-terminal"), ts = read("app/modules/harns-terminal/index.tsx"), mock = read("app/src/testing/harns-terminal-mock.tsx");
  const fns = sorted([...kt.matchAll(/\bAsyncFunction\("(\w+)"\)/g)].map((x) => x[1]));
  const handle = sorted([.../export type HarnsTerminalHandle = \{([^}]*)\}/.exec(ts)[1].matchAll(/(\w+)\(/g)].map((x) => x[1]));
  assert.deepEqual(handle, fns, "HarnsTerminalHandle has each of the view's AsyncFunctions");
  const events = sorted([...kt.matchAll(/\bEvents\(([^)]*)\)/g)].flatMap(([, l]) => [...l.matchAll(/"(\w+)"/g)].map((x) => x[1])));
  const props = sorted([...kt.matchAll(/\bProp\("(\w+)"\)/g)].map((x) => x[1]));
  const declared = /type NativeProps = ViewProps & \{([\s\S]*?)\n\};/.exec(ts)[1];
  for (const p of [...events, ...props]) assert.match(declared, new RegExp(`\\b${p}\\??:`), `NativeProps declares ${p}`);
  for (const f of fns) assert.match(mock, new RegExp(`\\b${f}\\b`), `the mock's handle has ${f}, so a test can call it through a ref`);
});
