/**
 * A harness is an adapter in model/harnesses plus an entry in each list that names them all. The app's lists are checked
 * by its types; these are the ones types don't reach.
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { PROGRAMS } from "../model/agents.js";
import { PAST_HARNESSES, resumeArgv } from "../model/sidebar/past-sessions.js";
import { HARNESSES as USAGE } from "../model/token-usage.js";

const here = (path) => new URL(`../${path}`, import.meta.url);
const read = (path) => readFileSync(here(path), "utf8");
const files = readdirSync(here("model/harnesses")).filter((f) => f.endsWith(".js") && /^export default \{/m.test(read(`model/harnesses/${f}`)));
const adapters = await Promise.all(files.map(async (f) => ({ file: f, ...(await import(here(`model/harnesses/${f}`).href)).default })));
const named = (list) => [...list].sort();

test("every adapter is a program harns knows, and every program has one", () => {
  assert.ok(adapters.length >= 6);
  assert.deepEqual(named(Object.keys(PROGRAMS)), named(adapters.map((h) => h.id)), "PROGRAMS in model/agents.js");
});

test("Past sessions and token usage list every harness", () => {
  const labels = named(adapters.map((h) => h.label));
  assert.deepEqual(named(Object.values(PAST_HARNESSES)), labels, "PAST_HARNESSES in model/sidebar/past-sessions.js (and scripts/past_sessions.py finds its sessions)");
  assert.deepEqual(named(USAGE.map((h) => h.name)), labels, "HARNESSES in model/token-usage.js (and its probe counts its tokens)");
  for (const a of Object.keys(PAST_HARNESSES)) assert.ok(resumeArgv({ a, id: "x", path: "/p" }, []).length > 1, `RESUME in model/sidebar/past-sessions.js has no way to reopen ${a}`);
});

test("every harness has a session reader that is shipped", () => {
  const readers = JSON.parse(read("readers/manifest.json"));
  assert.deepEqual(named(readers), named(readdirSync(here("readers")).filter((f) => f.endsWith(".py"))), "readers/manifest.json lists every reader");
  const source = readers.map((f) => read(`readers/${f}`)).join("\n");
  assert.deepEqual(named([...source.matchAll(/^READERS\["([^"]+)"\] =/gm)].map((m) => m[1])), named(adapters.map((h) => h.id)));
});

test("the layout's chat supports every harness", () => {
  const index = read("../harns-layout/src/agent-chat/harnesses/index.js");
  const imports = new Map([...index.matchAll(/^import (\w+) from "\.\/([\w-]+\.js)";/gm)].map((m) => [m[2], m[1]]));
  const listed = /fromEntries\(\[([^\]]+)\]/.exec(index)[1].split(",").map((s) => s.trim());
  assert.deepEqual(named(listed), named(adapters.map((h) => imports.get(h.file) ?? `(${h.file} isn't imported)`)), "harns-layout/src/agent-chat/harnesses/index.js");
});

test("every harness says what it calls itself in its terminal title, and session titles drop it", async () => {
  const { TITLED, harnessesCalled } = await import("../model/harnesses/titles.js");
  const { sessionTitle } = await import("../model/session-title.js");
  assert.deepEqual(named(TITLED.map((h) => h.id)), named(adapters.map((h) => h.id)), "TITLED in model/harnesses/titles.js");
  for (const h of adapters) {
    assert.ok(h.title?.names?.length, `${h.id} has no title.names`);
    for (const name of [h.id, ...h.title.names]) {
      assert.deepEqual(harnessesCalled(name.toUpperCase()).map((x) => x.id), [h.id], `${name} names ${h.id}`);
      for (const title of [`${name} · fix the login`, `${name} CLI | fix the login`, `${name} cli: fix the login`]) {
        assert.equal(sessionTitle({ app: h.id, title, cwd: "/srv/app" }), "fix the login", `${h.id}: ${title}`);
      }
      assert.equal(sessionTitle({ app: h.id, title: `${name} CLI`, cwd: "/srv/app" }), "", `${h.id}: a bare ${name} CLI says nothing`);
    }
  }
  assert.equal(sessionTitle({ app: "codex", title: "plan the release | gpt", cwd: "/srv/app" }), "plan the release");
  assert.equal(sessionTitle({ app: "pi", title: "plan the release | gpt", cwd: "/srv/app" }), "plan the release | gpt", "only Codex's title has a tail");
  assert.equal(sessionTitle({ program: { name: "Goose", key: "goose" }, title: "Goose - fix it" }), "fix it", "another program's own name still goes");
});
